// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {FeeMath} from "./libraries/FeeMath.sol";

/// @title MeemsVault
/// @notice Holds one market's liquidity position and fees, settles once after expiry, and pays survival claims.
/// @dev Trust boundary. Expiry, the lock, the split and settlement are enforced here and in the hook. Who earned
/// which survival reward is NOT: `attestor` computes it off-chain and publishes a Merkle root, and the only check
/// is that `guardian` can veto a root during the challenge window. Whatever the root says, claims cannot exceed
/// the survival reserve or touch principal and the other routes.
contract MeemsVault is IUnlockCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Config {
        IPoolManager poolManager;
        IHooks hook;
        IERC20 token;
        IERC20 quote;
        address funder;
        address creator;
        address treasury;
        address community;
        address attestor;
        address guardian;
        uint40 expiresAt;
        uint24 lpFee;
        int24 tickSpacing;
    }

    enum Route {
        Funder,
        Creator,
        Treasury,
        Community
    }

    /// @notice Time between publishing a root and the first claim, in which the guardian may veto it.
    uint256 public constant CHALLENGE_WINDOW = 1 days;

    address public immutable factory;
    IPoolManager public immutable poolManager;
    IHooks public immutable hook;
    IERC20 public immutable token;
    IERC20 public immutable quote;
    address public immutable funder;
    address public immutable creator;
    address public immutable treasury;
    address public immutable community;
    address public immutable attestor;
    address public immutable guardian;
    uint40 public immutable expiresAt;
    bool public immutable quoteIsCurrency0;
    uint24 private immutable _lpFee;
    int24 private immutable _tickSpacing;

    uint128 public liquidity;
    bool public settled;

    /// @notice Quote units owed to, and already paid to, each fixed destination.
    mapping(Route => uint256) public owed;
    mapping(Route => uint256) public paid;

    uint256 public principalReturned;
    uint256 public feesCollected;
    uint256 public survivalReserve;
    uint256 public survivalPaid;

    bytes32 public merkleRoot;
    uint256 public claimableFrom;
    mapping(address => bool) public claimed;

    event Provisioned(uint128 liquidity, uint256 quoteUsed, uint256 tokenUsed);
    event Settled(uint256 principal, uint256 residualTokens, uint256 fees, FeeMath.Split split);
    event Paid(Route indexed route, address indexed to, uint256 amount);
    event PaymentDeferred(Route indexed route, address indexed to, uint256 amount);
    event RootProposed(bytes32 indexed root, bytes32 datasetHash, uint256 claimableFrom);
    event RootVetoed(bytes32 indexed root);
    event Claimed(address indexed account, uint256 amount);

    error OnlyFactory();
    error OnlyPoolManager();
    error OnlyAttestor();
    error OnlyGuardian();
    error AlreadyProvisioned();
    error NotExpired();
    error AlreadySettled();
    error NotSettled();
    error NothingOwed();
    error EmptyRoot();
    error RootAlreadyProposed();
    error NoVetoableRoot();
    error RootNotClaimable();
    error CreatorExcluded();
    error AlreadyClaimed();
    error InvalidProof();
    error ExceedsReserve();

    constructor(Config memory c) {
        factory = msg.sender;
        poolManager = c.poolManager;
        hook = c.hook;
        token = c.token;
        quote = c.quote;
        funder = c.funder;
        creator = c.creator;
        treasury = c.treasury;
        community = c.community;
        attestor = c.attestor;
        guardian = c.guardian;
        expiresAt = c.expiresAt;
        quoteIsCurrency0 = address(c.quote) < address(c.token);
        _lpFee = c.lpFee;
        _tickSpacing = c.tickSpacing;
    }

    function poolKey() public view returns (PoolKey memory) {
        (address c0, address c1) =
            quoteIsCurrency0 ? (address(quote), address(token)) : (address(token), address(quote));
        return PoolKey({
            currency0: Currency.wrap(c0),
            currency1: Currency.wrap(c1),
            fee: _lpFee,
            tickSpacing: _tickSpacing,
            hooks: hook
        });
    }

    /// @notice Fees taken so far and not yet split. Zero once settled.
    function accruedFees() public view returns (uint256) {
        return poolManager.balanceOf(address(this), _quoteId());
    }

    // ---------------------------------------------------------------- launch

    /// @notice Deposits the full-range position. Called once, by the factory, in the launch transaction.
    /// @dev Unspent quote goes straight back to the funder. Unused token supply stays locked until settlement.
    function provision(uint128 liquidity_) external returns (uint256 quoteUsed) {
        if (msg.sender != factory) revert OnlyFactory();
        if (liquidity != 0) revert AlreadyProvisioned();
        liquidity = liquidity_;

        (BalanceDelta delta,) = _modifyLiquidity(int256(uint256(liquidity_)));
        (int128 quoteDelta, int128 tokenDelta) = _orient(delta);
        quoteUsed = uint256(-int256(quoteDelta));
        emit Provisioned(liquidity_, quoteUsed, uint256(-int256(tokenDelta)));

        uint256 unspent = quote.balanceOf(address(this));
        if (unspent != 0) quote.safeTransfer(funder, unspent);
    }

    // ---------------------------------------------------------------- settlement

    /// @notice Closes the market. Anyone may call it, once, at or after expiry.
    /// @dev Every payout is attempted, but a destination that rejects its transfer cannot block the others: the
    /// amount stays in `owed` and `release` retries it.
    function settle() external nonReentrant {
        if (block.timestamp < expiresAt) revert NotExpired();
        if (settled) revert AlreadySettled();
        settled = true;

        uint256 fees = accruedFees();
        (BalanceDelta delta, BalanceDelta donated) = _modifyLiquidity(-int256(uint256(liquidity)));
        // The LP fee is zero, so position fees can only be donations. They are income, not principal.
        (int128 quoteDelta,) = _orient(delta);
        (int128 quoteDonated,) = _orient(donated);
        uint256 donation = uint256(int256(quoteDonated));
        uint256 principal = uint256(int256(quoteDelta)) - donation;
        fees += donation;

        FeeMath.Split memory s = FeeMath.split(fees);
        principalReturned = principal;
        feesCollected = fees;
        survivalReserve = s.survival;
        owed[Route.Funder] = principal;
        owed[Route.Creator] = s.creator;
        owed[Route.Treasury] = s.treasury;
        owed[Route.Community] = s.community;

        // LP principal has two sides. The token side is returned too: neither sold nor destroyed.
        uint256 residualTokens = token.balanceOf(address(this));
        emit Settled(principal, residualTokens, fees, s);
        if (residualTokens != 0) token.safeTransfer(funder, residualTokens);

        _pay(Route.Funder);
        _pay(Route.Creator);
        _pay(Route.Treasury);
        _pay(Route.Community);
    }

    /// @notice Retries a deferred payment to its fixed destination. Anyone may call it.
    function release(Route route) external nonReentrant {
        if (owed[route] == 0) revert NothingOwed();
        _pay(route);
    }

    function destinationOf(Route route) public view returns (address) {
        if (route == Route.Funder) return funder;
        if (route == Route.Creator) return creator;
        if (route == Route.Treasury) return treasury;
        return community;
    }

    // ---------------------------------------------------------------- survival rewards (attested)

    /// @notice Publishes the survival allocation. `datasetHash` identifies the published exposure dataset.
    function proposeRoot(bytes32 root, bytes32 datasetHash) external {
        if (msg.sender != attestor) revert OnlyAttestor();
        if (!settled) revert NotSettled();
        if (root == bytes32(0)) revert EmptyRoot();
        if (merkleRoot != bytes32(0)) revert RootAlreadyProposed();
        merkleRoot = root;
        claimableFrom = block.timestamp + CHALLENGE_WINDOW;
        emit RootProposed(root, datasetHash, claimableFrom);
    }

    /// @notice Discards a root inside its challenge window. After the window the root is final.
    function vetoRoot() external {
        if (msg.sender != guardian) revert OnlyGuardian();
        bytes32 root = merkleRoot;
        if (root == bytes32(0) || block.timestamp >= claimableFrom) revert NoVetoableRoot();
        merkleRoot = bytes32(0);
        claimableFrom = 0;
        emit RootVetoed(root);
    }

    function leafOf(address account, uint256 amount) public view returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(block.chainid, address(this), account, amount))));
    }

    /// @notice Pays `account` its attested reward. Anyone may submit the proof; only `account` is paid.
    function claim(address account, uint256 amount, bytes32[] calldata proof) external nonReentrant {
        if (merkleRoot == bytes32(0) || block.timestamp < claimableFrom) revert RootNotClaimable();
        if (account == creator) revert CreatorExcluded();
        if (claimed[account]) revert AlreadyClaimed();
        if (!MerkleProof.verifyCalldata(proof, merkleRoot, leafOf(account, amount))) revert InvalidProof();
        if (amount > survivalReserve) revert ExceedsReserve();

        claimed[account] = true;
        survivalReserve -= amount;
        survivalPaid += amount;
        emit Claimed(account, amount);
        quote.safeTransfer(account, amount);
    }

    // ---------------------------------------------------------------- PoolManager plumbing

    /// @dev The PoolManager only calls back the contract that called `unlock`, so `data` is always our own.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert OnlyPoolManager();
        int256 liquidityDelta = abi.decode(data, (int256));
        PoolKey memory key = poolKey();

        (BalanceDelta delta, BalanceDelta feesAccrued) = poolManager.modifyLiquidity(
            key,
            IPoolManager.ModifyLiquidityParams({
                tickLower: TickMath.minUsableTick(key.tickSpacing),
                tickUpper: TickMath.maxUsableTick(key.tickSpacing),
                liquidityDelta: liquidityDelta,
                salt: bytes32(0)
            }),
            ""
        );
        _clear(key.currency0, delta.amount0());
        _clear(key.currency1, delta.amount1());

        if (liquidityDelta < 0) {
            uint256 claims = accruedFees();
            if (claims != 0) {
                poolManager.burn(address(this), _quoteId(), claims);
                poolManager.take(Currency.wrap(address(quote)), address(this), claims);
            }
        }
        return abi.encode(delta, feesAccrued);
    }

    function _modifyLiquidity(int256 liquidityDelta) private returns (BalanceDelta, BalanceDelta) {
        return abi.decode(poolManager.unlock(abi.encode(liquidityDelta)), (BalanceDelta, BalanceDelta));
    }

    function _clear(Currency currency, int128 amount) private {
        if (amount < 0) {
            poolManager.sync(currency);
            IERC20(Currency.unwrap(currency)).safeTransfer(address(poolManager), uint256(-int256(amount)));
            poolManager.settle();
        } else if (amount > 0) {
            poolManager.take(currency, address(this), uint256(int256(amount)));
        }
    }

    function _pay(Route route) private {
        uint256 amount = owed[route];
        if (amount == 0) return;
        address to = destinationOf(route);
        owed[route] = 0;
        paid[route] += amount;
        if (quote.trySafeTransfer(to, amount)) {
            emit Paid(route, to, amount);
        } else {
            owed[route] = amount;
            paid[route] -= amount;
            emit PaymentDeferred(route, to, amount);
        }
    }

    function _orient(BalanceDelta delta) private view returns (int128 quoteDelta, int128 tokenDelta) {
        return quoteIsCurrency0 ? (delta.amount0(), delta.amount1()) : (delta.amount1(), delta.amount0());
    }

    function _quoteId() private view returns (uint256) {
        return uint256(uint160(address(quote)));
    }
}
