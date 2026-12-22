// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {MeemsHook} from "./MeemsHook.sol";
import {MeemsToken} from "./MeemsToken.sol";
import {MeemsVault} from "./MeemsVault.sol";

/// @title MeemsFactory
/// @notice Creates the hook once, then launches markets: token, vault, pool and liquidity in one transaction.
/// @dev No owner. Protocol destinations, roles and the quote allowlist are fixed at deployment.
contract MeemsFactory is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Roles {
        address treasury;
        address community;
        address attestor;
        address guardian;
    }

    /// @dev Only plain ERC-20s belong here: no native currency, fee-on-transfer or rebasing assets.
    struct QuoteAsset {
        address asset;
        uint256 minLiquidity;
    }

    struct LaunchParams {
        string name;
        string symbol;
        uint256 supply;
        bytes32 salt;
        address creator;
        address quote;
        uint256 maxQuote;
        uint128 liquidity;
        uint160 sqrtPriceX96;
        uint40 duration;
        uint16 feeBps;
        /// @dev Opening anti-snipe fee. Equal to `feeBps` (with a zero window) to disable it.
        uint16 startFeeBps;
        uint40 decayWindow;
    }

    uint24 public constant LP_FEE = 0;
    int24 public constant TICK_SPACING = 60;
    uint256 public constant MAX_SUPPLY = type(uint96).max;

    // Bounds are prototype values. Only the 10-minute floor comes from a recorded recommendation (D10).
    uint40 public constant MIN_DURATION = 10 minutes;
    uint40 public constant MAX_DURATION = 45 days;
    uint16 public constant MAX_FEE_BPS = 1_000;
    uint16 public constant MAX_START_FEE_BPS = 2_000;
    uint40 public constant MAX_DECAY_WINDOW = 5 minutes;

    IPoolManager public immutable poolManager;
    MeemsHook public immutable hook;
    address public immutable treasury;
    address public immutable community;
    address public immutable attestor;
    address public immutable guardian;

    /// @notice Minimum quote liquidity per allowed quote asset. Zero means the asset is not allowed.
    mapping(address => uint256) public minLiquidityOf;

    event MarketLaunched(
        address indexed vault,
        address indexed token,
        address indexed funder,
        address creator,
        address quote,
        uint40 expiresAt,
        uint16 feeBps,
        uint16 startFeeBps,
        uint40 decayEndsAt
    );

    error ZeroAddress();
    error RolesNotSeparated();
    error InvalidQuoteAsset();
    error QuoteNotAllowed();
    error InvalidSupply();
    error InvalidDuration();
    error InvalidFee();
    error InsufficientLiquidity();

    /// @param hookSalt Mined so the hook's CREATE2 address carries the 0x2ACC permission bits.
    constructor(IPoolManager poolManager_, Roles memory roles, QuoteAsset[] memory quotes, bytes32 hookSalt) {
        if (
            address(poolManager_) == address(0) || roles.treasury == address(0)
                || roles.community == address(0) || roles.attestor == address(0)
                || roles.guardian == address(0)
        ) revert ZeroAddress();
        if (roles.attestor == roles.guardian) revert RolesNotSeparated();
        poolManager = poolManager_;
        treasury = roles.treasury;
        community = roles.community;
        attestor = roles.attestor;
        guardian = roles.guardian;
        for (uint256 i = 0; i < quotes.length; i++) {
            if (quotes[i].asset == address(0) || quotes[i].minLiquidity == 0) revert InvalidQuoteAsset();
            minLiquidityOf[quotes[i].asset] = quotes[i].minLiquidity;
        }
        hook = new MeemsHook{salt: hookSalt}(poolManager_, address(this));
    }

    /// @notice The address a launch by `funder` would give its token. The token's side of the pair, and so the
    /// meaning of `sqrtPriceX96`, depends on it.
    function predictToken(address funder, LaunchParams calldata p) external view returns (address) {
        bytes32 initCodeHash = keccak256(
            abi.encodePacked(type(MeemsToken).creationCode, abi.encode(p.name, p.symbol, p.supply))
        );
        return address(
            uint160(
                uint256(
                    keccak256(
                        abi.encodePacked(bytes1(0xff), address(this), _salt(funder, p.salt), initCodeHash)
                    )
                )
            )
        );
    }

    /// @notice Launches a market funded by the caller, who must have approved `maxQuote`. Trading is open when
    /// the transaction ends, and no rule can change afterwards.
    function launch(LaunchParams calldata p) external nonReentrant returns (MeemsVault vault) {
        _validate(p);
        uint40 startedAt = uint40(block.timestamp);
        uint40 expiresAt = startedAt + p.duration;

        MeemsToken token = new MeemsToken{salt: _salt(msg.sender, p.salt)}(p.name, p.symbol, p.supply);
        vault = new MeemsVault(
            MeemsVault.Config({
                poolManager: poolManager,
                hook: IHooks(address(hook)),
                token: IERC20(address(token)),
                quote: IERC20(p.quote),
                funder: msg.sender,
                creator: p.creator,
                treasury: treasury,
                community: community,
                attestor: attestor,
                guardian: guardian,
                expiresAt: expiresAt,
                lpFee: LP_FEE,
                tickSpacing: TICK_SPACING
            })
        );

        PoolKey memory key = vault.poolKey();
        hook.register(
            key,
            MeemsHook.Market({
                vault: address(vault),
                startedAt: startedAt,
                expiresAt: expiresAt,
                quoteIsCurrency0: vault.quoteIsCurrency0(),
                decayEndsAt: startedAt + p.decayWindow,
                feeBps: p.feeBps,
                startFeeBps: p.startFeeBps
            })
        );
        poolManager.initialize(key, p.sqrtPriceX96);

        IERC20(address(token)).safeTransfer(address(vault), p.supply);
        IERC20(p.quote).safeTransferFrom(msg.sender, address(vault), p.maxQuote);
        if (vault.provision(p.liquidity) < minLiquidityOf[p.quote]) revert InsufficientLiquidity();

        emit MarketLaunched(
            address(vault),
            address(token),
            msg.sender,
            p.creator,
            p.quote,
            expiresAt,
            p.feeBps,
            p.startFeeBps,
            startedAt + p.decayWindow
        );
    }

    function _validate(LaunchParams calldata p) private view {
        if (p.creator == address(0)) revert ZeroAddress();
        if (minLiquidityOf[p.quote] == 0) revert QuoteNotAllowed();
        if (p.supply == 0 || p.supply > MAX_SUPPLY) revert InvalidSupply();
        if (p.duration < MIN_DURATION || p.duration > MAX_DURATION) revert InvalidDuration();
        if (p.feeBps == 0 || p.feeBps > MAX_FEE_BPS) revert InvalidFee();
        if (p.startFeeBps < p.feeBps || p.startFeeBps > MAX_START_FEE_BPS) revert InvalidFee();
        if (p.decayWindow > MAX_DECAY_WINDOW) revert InvalidFee();
        // A higher opening fee needs a window to decay over, and a window needs a higher opening fee.
        if ((p.startFeeBps > p.feeBps) != (p.decayWindow != 0)) revert InvalidFee();
    }

    function _salt(address funder, bytes32 salt) private pure returns (bytes32) {
        return keccak256(abi.encode(funder, salt));
    }
}
