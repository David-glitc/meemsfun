---------------------- MODULE MEEMS ----------------------
EXTENDS Naturals, Integers, FiniteSets

(*
  MEEMS: time-bounded meme market protocol.

  Reference TLA+ model for a single market. It covers:
    - fixed and externally verified randomized expiry
    - the market lifecycle, including a fail-stop HALTED state
    - SPL-style token inventory conservation
    - balance-time survival exposure
    - creator / survival / treasury / community fee accounting
    - LP custody and permissionless expiry settlement
    - idempotent survival and creator claims

  All monetary values are integer base units. Time is a logical clock in
  seconds; the model does not represent slots, drift or transaction latency.

  This is an executable specification, not a proof that a Rust or TypeScript
  implementation conforms to it. Correspondence must be tested separately.

  Enforcement selects who enforces the lifecycle:
    - "SERVER": the MEEMS controller does (V0). This is the original model.
    - "HOOK":   a Uniswap v4 hook and a per-market vault do, on-chain
                (docs/09-evm-v4-hook.md, contracts/). Launch and settlement are
                single atomic transactions, fees are taken inside each swap, LP
                principal is accounted for, and survival rewards are paid
                against an attested root that the model allows to be wrong.

  Known abstractions (see docs/formal/README.md):
    - the external AMM and its slippage are not modelled
    - direct secondary-market trading after MEEMS withdrawal is not modelled
    - randomized expiry is an input assumption, not a commit-reveal protocol
    - LP withdrawal is atomic and cannot fail
    - HALTED has no recovery transition
*)

CONSTANTS
    Wallets,
    Creator,
    Treasury,
    Community,

    InitialTime,
    ChosenDuration,
    MinDuration,
    MaxDuration,
    ExpiryMode,

    InitialInventory,

    CreatorBps,
    SurvivalBps,
    TreasuryBps,
    CommunityBps,

    MaxTrade,
    MaxTotalFees,

    RandomnessVerified,

    Enforcement,
    InitialPrincipal

ASSUME Wallets # {}
ASSUME Creator \in Wallets
ASSUME Treasury \notin Wallets
ASSUME Community \notin Wallets

ASSUME InitialTime \in Nat
ASSUME MinDuration \in Nat
ASSUME MaxDuration \in Nat
ASSUME ChosenDuration \in Nat
ASSUME MinDuration > 0
ASSUME MinDuration <= MaxDuration
ASSUME ChosenDuration >= MinDuration
ASSUME ChosenDuration <= MaxDuration

ASSUME ExpiryMode \in {"FIXED", "RANDOM"}
ASSUME ExpiryMode = "RANDOM" => RandomnessVerified = TRUE

ASSUME InitialInventory \in Nat

\* The bounded model starts with the whole supply in the pool. The creator
\* can still acquire tokens through Buy, but earns no survival exposure.
InitialBalances == [w \in Wallets |-> 0]

ASSUME CreatorBps \in Nat
ASSUME SurvivalBps \in Nat
ASSUME TreasuryBps \in Nat
ASSUME CommunityBps \in Nat
ASSUME CreatorBps + SurvivalBps + TreasuryBps + CommunityBps = 10000

ASSUME MaxTrade \in Nat
ASSUME MaxTrade > 0
ASSUME MaxTotalFees \in Nat
ASSUME MaxTotalFees > 0

ASSUME Enforcement \in {"SERVER", "HOOK"}
\* Quote principal deposited at launch. Only the HOOK model accounts for it.
ASSUME InitialPrincipal \in Nat

\* ----------------------------------------------------------
\* State domains
\* ----------------------------------------------------------

MarketStates ==
    {"CREATED",
     "FUNDING",
     "LIVE",
     "EXPIRY_PENDING",
     "SETTLING",
     "EXPIRED",
     "HALTED"}

HaltReasons == {"NONE", "SECURITY", "INTEGRATION", "EMERGENCY"}

RootStates == {"NONE", "PENDING", "FINAL"}

\* ----------------------------------------------------------
\* State variables
\* ----------------------------------------------------------

VARIABLES

    state,
    now,
    expiry,

    funded,
    marketEnabled,

    lpControlled,
    lpWithdrawn,
    settlementComplete,

    poolInventory,
    balances,

    grossFeesObserved,
    feePending,
    feesCollected,

    creatorOwed,
    creatorPaid,

    survivalReserve,
    survivalOwed,
    survivalPaid,

    treasuryOwed,
    treasuryPaid,

    communityOwed,
    communityPaid,

    exposure,
    rewardAllocated,

    claimReceipts,
    settlementAttempts,

    randomnessCommitted,
    haltedReason,

    \* HOOK model only. Constant in the SERVER model.
    principalLocked,
    funderOwed,
    funderPaid,
    survivalFunded,
    rootState,
    attested,
    lastSwapAt

hookVars ==
    <<principalLocked,
      funderOwed,
      funderPaid,
      survivalFunded,
      rootState,
      attested,
      lastSwapAt>>

vars ==
    <<state,
      now,
      expiry,
      funded,
      marketEnabled,
      lpControlled,
      lpWithdrawn,
      settlementComplete,
      poolInventory,
      balances,
      grossFeesObserved,
      feePending,
      feesCollected,
      creatorOwed,
      creatorPaid,
      survivalReserve,
      survivalOwed,
      survivalPaid,
      treasuryOwed,
      treasuryPaid,
      communityOwed,
      communityPaid,
      exposure,
      rewardAllocated,
      claimReceipts,
      settlementAttempts,
      randomnessCommitted,
      haltedReason,
      hookVars>>

\* ----------------------------------------------------------
\* Recursive summation
\* ----------------------------------------------------------

RECURSIVE SumWallets(_, _)

SumWallets(f, S) ==
    IF S = {}
    THEN 0
    ELSE
        LET w == CHOOSE x \in S : TRUE
        IN f[w] + SumWallets(f, S \ {w})

TotalWalletBalances ==
    SumWallets(balances, Wallets)

TotalInitialBalances ==
    SumWallets(InitialBalances, Wallets)

TotalExposure ==
    SumWallets(exposure, Wallets)

TotalSurvivalOwed ==
    SumWallets(survivalOwed, Wallets)

TotalSurvivalPaid ==
    SumWallets(survivalPaid, Wallets)

TotalTokenSupply ==
    InitialInventory + TotalInitialBalances

\* ----------------------------------------------------------
\* Initial state
\* ----------------------------------------------------------

Init ==
    /\ state = "CREATED"
    /\ now = InitialTime
    /\ expiry = InitialTime + ChosenDuration

    /\ funded = FALSE
    /\ marketEnabled = FALSE

    /\ lpControlled = FALSE
    /\ lpWithdrawn = FALSE
    /\ settlementComplete = FALSE

    /\ poolInventory = InitialInventory
    /\ balances = InitialBalances

    /\ grossFeesObserved = 0
    /\ feePending = 0
    /\ feesCollected = 0

    /\ creatorOwed = 0
    /\ creatorPaid = 0

    /\ survivalReserve = 0
    /\ survivalOwed = [w \in Wallets |-> 0]
    /\ survivalPaid = [w \in Wallets |-> 0]

    /\ treasuryOwed = 0
    /\ treasuryPaid = 0

    /\ communityOwed = 0
    /\ communityPaid = 0

    /\ exposure = [w \in Wallets |-> 0]
    /\ rewardAllocated = FALSE

    /\ claimReceipts = {}
    /\ settlementAttempts = 0

    /\ randomnessCommitted =
         IF ExpiryMode = "RANDOM"
         THEN RandomnessVerified
         ELSE TRUE

    /\ haltedReason = "NONE"

    /\ principalLocked = 0
    /\ funderOwed = 0
    /\ funderPaid = 0
    /\ survivalFunded = 0
    /\ rootState = "NONE"
    /\ attested = [w \in Wallets |-> 0]
    /\ lastSwapAt = InitialTime

\* ----------------------------------------------------------
\* Funding and activation
\* ----------------------------------------------------------

BeginFunding ==
    /\ state = "CREATED"

    /\ state' = "FUNDING"

    /\ UNCHANGED <<
        now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

FundMarket ==
    /\ state = "FUNDING"
    /\ ~funded
    /\ now < expiry

    /\ funded' = TRUE
    /\ lpControlled' = TRUE

    /\ UNCHANGED <<
        state, now, expiry,
        marketEnabled,
        lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

ActivateMarket ==
    /\ state = "FUNDING"
    /\ funded
    /\ lpControlled
    /\ now < expiry
    /\ randomnessCommitted

    /\ state' = "LIVE"
    /\ marketEnabled' = TRUE

    /\ UNCHANGED <<
        now, expiry,
        funded,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

\* ----------------------------------------------------------
\* Logical time and expiry
\* ----------------------------------------------------------

(*
  A normal tick. The guard now + 1 < expiry keeps LIVE states strictly
  before expiry, so ExpirySafety is not transiently violated.
*)
AdvanceTime ==
    /\ state = "LIVE"
    /\ now + 1 < expiry

    /\ now' = now + 1

    /\ exposure' =
        [w \in Wallets |->
            exposure[w] +
            IF w = Creator
            THEN 0
            ELSE balances[w]]

    /\ UNCHANGED <<
        state, expiry, funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

(*
  Time reaches the committed expiry. Moving the clock and disabling trading
  happen in one atomic step; the remaining exposure interval is accrued at
  the pre-expiry balances.
*)
ReachExpiry ==
    /\ state = "LIVE"
    /\ now < expiry

    /\ now' = expiry
    /\ state' = "EXPIRY_PENDING"
    /\ marketEnabled' = FALSE

    /\ exposure' =
        [w \in Wallets |->
            exposure[w] +
            IF w = Creator
            THEN 0
            ELSE (expiry - now) * balances[w]]

    /\ UNCHANGED <<
        expiry, funded,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

\* ----------------------------------------------------------
\* Trading
\* ----------------------------------------------------------

Buy(w, amount) ==
    /\ w \in Wallets
    /\ amount \in 1..MaxTrade
    /\ state = "LIVE"
    /\ marketEnabled
    /\ now < expiry
    /\ amount <= poolInventory

    /\ balances' =
        [balances EXCEPT ![w] = @ + amount]

    /\ poolInventory' = poolInventory - amount

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

Sell(w, amount) ==
    /\ w \in Wallets
    /\ amount \in 1..MaxTrade
    /\ state = "LIVE"
    /\ marketEnabled
    /\ now < expiry
    /\ amount <= balances[w]

    /\ balances' =
        [balances EXCEPT ![w] = @ - amount]

    /\ poolInventory' = poolInventory + amount

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

\* ----------------------------------------------------------
\* Fee observation and allocation
\* ----------------------------------------------------------

ObserveFee(amount) ==
    /\ amount \in 1..MaxTotalFees
    /\ grossFeesObserved + amount <= MaxTotalFees

    /\ state = "LIVE"
    /\ marketEnabled
    /\ now < expiry

    /\ grossFeesObserved' = grossFeesObserved + amount
    /\ feePending' = feePending + amount

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

CollectFees ==
    /\ feePending > 0
    /\ state \in {"LIVE", "EXPIRY_PENDING", "SETTLING"}

    /\ LET amount == feePending
           creatorPart == (amount * CreatorBps) \div 10000
           survivalPart == (amount * SurvivalBps) \div 10000
           treasuryPart == (amount * TreasuryBps) \div 10000
           communityPart == (amount * CommunityBps) \div 10000
           dust == amount - creatorPart - survivalPart
                          - treasuryPart - communityPart
       IN
       /\ creatorOwed' = creatorOwed + creatorPart
       /\ survivalReserve' = survivalReserve + survivalPart
       /\ treasuryOwed' = treasuryOwed + treasuryPart + dust
       /\ communityOwed' = communityOwed + communityPart
       /\ feesCollected' = feesCollected + amount
       /\ feePending' = 0

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved,
        creatorPaid,
        survivalOwed, survivalPaid,
        treasuryPaid,
        communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

\* ----------------------------------------------------------
\* Settlement
\* ----------------------------------------------------------

BeginSettlement ==
    /\ state = "EXPIRY_PENDING"
    /\ now >= expiry
    /\ ~marketEnabled

    /\ state' = "SETTLING"

    /\ UNCHANGED <<
        now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

WithdrawControlledLiquidity ==
    /\ state = "SETTLING"
    /\ lpControlled
    /\ now >= expiry

    /\ lpControlled' = FALSE
    /\ lpWithdrawn' = TRUE
    /\ settlementAttempts' = settlementAttempts + 1

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

AllocateSurvivalRewards ==
    /\ state = "SETTLING"
    /\ lpWithdrawn
    /\ ~rewardAllocated

    /\ LET totalExposure == TotalExposure
           reserve == survivalReserve

           newOwed ==
               [w \in Wallets |->
                   IF w = Creator
                   THEN 0
                   ELSE IF totalExposure = 0
                   THEN 0
                   ELSE (reserve * exposure[w]) \div totalExposure]

           distributed == SumWallets(newOwed, Wallets)
       IN
       /\ survivalOwed' =
            [w \in Wallets |-> survivalOwed[w] + newOwed[w]]
       /\ treasuryOwed' =
            treasuryOwed + (reserve - distributed)
       /\ survivalReserve' = 0
       /\ rewardAllocated' = TRUE

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalPaid,
        treasuryPaid,
        communityOwed, communityPaid,
        exposure,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

\* ----------------------------------------------------------
\* Claims and payouts
\* ----------------------------------------------------------

ClaimSurvival(w) ==
    /\ w \in Wallets
    /\ w # Creator
    /\ state \in {"SETTLING", "EXPIRED"}
    /\ rewardAllocated
    /\ survivalOwed[w] > 0
    /\ w \notin claimReceipts

    /\ survivalPaid' =
        [survivalPaid EXCEPT ![w] = @ + survivalOwed[w]]
    /\ survivalOwed' =
        [survivalOwed EXCEPT ![w] = 0]
    /\ claimReceipts' = claimReceipts \cup {w}

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

ClaimCreator ==
    /\ state \in {"SETTLING", "EXPIRED"}
    /\ creatorOwed > 0

    /\ creatorPaid' = creatorPaid + creatorOwed
    /\ creatorOwed' = 0

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

PayTreasury ==
    /\ state \in {"SETTLING", "EXPIRED"}
    /\ treasuryOwed > 0

    /\ treasuryPaid' = treasuryPaid + treasuryOwed
    /\ treasuryOwed' = 0

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

PayCommunity ==
    /\ state \in {"SETTLING", "EXPIRED"}
    /\ communityOwed > 0

    /\ communityPaid' = communityPaid + communityOwed
    /\ communityOwed' = 0

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

FinalizeMarket ==
    /\ state = "SETTLING"
    /\ now >= expiry
    /\ lpWithdrawn
    /\ rewardAllocated
    /\ feePending = 0
    /\ ~settlementComplete

    /\ state' = "EXPIRED"
    /\ settlementComplete' = TRUE

    /\ UNCHANGED <<
        now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

\* ----------------------------------------------------------
\* Emergency halt (fail-stop placeholder)
\* ----------------------------------------------------------

HaltMarket(reason) ==
    /\ state = "LIVE"
    /\ reason \in HaltReasons
    /\ reason # "NONE"

    /\ state' = "HALTED"
    /\ marketEnabled' = FALSE
    /\ haltedReason' = reason

    /\ UNCHANGED <<
        now, expiry,
        funded,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted,
        hookVars
        >>

\* ----------------------------------------------------------
\* On-chain enforcement by the v4 hook and vault (Enforcement = "HOOK")
\* ----------------------------------------------------------

(*
  MeemsFactory.launch: creation, funding and activation in one transaction.
*)
HookLaunch ==
    /\ state = "CREATED"
    /\ now < expiry
    /\ randomnessCommitted

    /\ state' = "LIVE"
    /\ funded' = TRUE
    /\ lpControlled' = TRUE
    /\ marketEnabled' = TRUE
    /\ principalLocked' = InitialPrincipal

    /\ UNCHANGED <<
        now, expiry,
        lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        funderOwed, funderPaid, survivalFunded,
        rootState, attested, lastSwapAt
        >>

(*
  A swap through the pool. The only lifecycle guard is the clock, as in
  MeemsHook.beforeSwap: no state flag and no keeper. The fee is taken in the
  same step. `delta` is the change in the wallet's tokens.
*)
HookSwap(w, delta, fee) ==
    /\ funded
    /\ now < expiry
    /\ delta # 0
    /\ poolInventory - delta >= 0
    /\ balances[w] + delta >= 0
    /\ grossFeesObserved + fee <= MaxTotalFees

    /\ balances' = [balances EXCEPT ![w] = @ + delta]
    /\ poolInventory' = poolInventory - delta
    /\ grossFeesObserved' = grossFeesObserved + fee
    /\ feePending' = feePending + fee
    /\ lastSwapAt' = now

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        principalLocked, funderOwed, funderPaid, survivalFunded,
        rootState, attested
        >>

(*
  MeemsVault.settle: withdraw, split the fees and credit every destination in
  one transaction. Guarded by the clock and by not having settled before.
*)
HookSettle ==
    /\ funded
    /\ now >= expiry
    /\ ~lpWithdrawn

    /\ state' = "SETTLING"
    /\ lpControlled' = FALSE
    /\ lpWithdrawn' = TRUE
    /\ settlementAttempts' = settlementAttempts + 1
    /\ principalLocked' = 0
    /\ funderOwed' = funderOwed + principalLocked

    /\ LET creatorPart == (feePending * CreatorBps) \div 10000
           survivalPart == (feePending * SurvivalBps) \div 10000
           communityPart == (feePending * CommunityBps) \div 10000
       IN
       /\ creatorOwed' = creatorOwed + creatorPart
       /\ survivalReserve' = survivalReserve + survivalPart
       /\ survivalFunded' = survivalPart
       /\ communityOwed' = communityOwed + communityPart
       /\ treasuryOwed' =
            treasuryOwed + feePending
                - creatorPart - survivalPart - communityPart
       /\ feesCollected' = feesCollected + feePending
       /\ feePending' = 0

    /\ UNCHANGED <<
        now, expiry,
        funded, marketEnabled, settlementComplete,
        poolInventory, balances,
        grossFeesObserved,
        creatorPaid, survivalOwed, survivalPaid,
        treasuryPaid, communityPaid,
        exposure, rewardAllocated,
        claimReceipts,
        randomnessCommitted, haltedReason,
        funderPaid, rootState, attested, lastSwapAt
        >>

PayFunder ==
    /\ funderOwed > 0

    /\ funderPaid' = funderPaid + funderOwed
    /\ funderOwed' = 0

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        principalLocked, survivalFunded,
        rootState, attested, lastSwapAt
        >>

(*
  The attestor publishes an allocation. It is deliberately NOT tied to
  `exposure`: the chain cannot check it, so the model lets it be anything,
  including one that names the creator or promises more than the reserve.
*)
ProposeRoot(allocation) ==
    /\ lpWithdrawn
    /\ rootState = "NONE"

    /\ rootState' = "PENDING"
    /\ attested' = allocation

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        principalLocked, funderOwed, funderPaid, survivalFunded,
        lastSwapAt
        >>

\* The guardian discards a root inside the challenge window.
VetoRoot ==
    /\ rootState = "PENDING"

    /\ rootState' = "NONE"
    /\ attested' = [w \in Wallets |-> 0]

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        principalLocked, funderOwed, funderPaid, survivalFunded,
        lastSwapAt
        >>

\* The challenge window closes without a veto. The market is now EXPIRED.
FinalizeRoot ==
    /\ rootState = "PENDING"

    /\ rootState' = "FINAL"
    /\ rewardAllocated' = TRUE
    /\ state' = "EXPIRED"
    /\ settlementComplete' = TRUE

    /\ UNCHANGED <<
        now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalReserve, survivalOwed, survivalPaid,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure,
        claimReceipts, settlementAttempts,
        randomnessCommitted, haltedReason,
        principalLocked, funderOwed, funderPaid, survivalFunded,
        attested, lastSwapAt
        >>

(*
  MeemsVault.claim. The reserve check is what keeps a bad root from reaching
  principal or the other fee routes.
*)
ClaimAttested(w) ==
    /\ rootState = "FINAL"
    /\ w # Creator
    /\ w \notin claimReceipts
    /\ attested[w] > 0
    /\ attested[w] <= survivalReserve

    /\ survivalReserve' = survivalReserve - attested[w]
    /\ survivalPaid' = [survivalPaid EXCEPT ![w] = @ + attested[w]]
    /\ claimReceipts' = claimReceipts \cup {w}

    /\ UNCHANGED <<
        state, now, expiry,
        funded, marketEnabled,
        lpControlled, lpWithdrawn, settlementComplete,
        poolInventory, balances,
        grossFeesObserved, feePending, feesCollected,
        creatorOwed, creatorPaid,
        survivalOwed,
        treasuryOwed, treasuryPaid,
        communityOwed, communityPaid,
        exposure, rewardAllocated,
        settlementAttempts,
        randomnessCommitted, haltedReason,
        hookVars
        >>

\* ----------------------------------------------------------
\* Next-state relation
\* ----------------------------------------------------------

ServerNext ==
    \/ BeginFunding
    \/ FundMarket
    \/ ActivateMarket
    \/ AdvanceTime

    \/ \E w \in Wallets :
       \E amount \in 1..MaxTrade :
          Buy(w, amount)

    \/ \E w \in Wallets :
       \E amount \in 1..MaxTrade :
          Sell(w, amount)

    \/ \E amount \in 1..MaxTotalFees :
          ObserveFee(amount)

    \/ CollectFees

    \/ ReachExpiry
    \/ BeginSettlement
    \/ WithdrawControlledLiquidity
    \/ AllocateSurvivalRewards

    \/ \E w \in Wallets :
          ClaimSurvival(w)

    \/ ClaimCreator
    \/ PayTreasury
    \/ PayCommunity

    \/ FinalizeMarket

    \/ \E reason \in {"SECURITY", "INTEGRATION", "EMERGENCY"} :
          HaltMarket(reason)

(*
  The hook deployment. ReachExpiry is the chain clock crossing the boundary,
  not a transaction. There is no HaltMarket: the contracts cannot be paused
  (D11 is open).
*)
HookNext ==
    \/ HookLaunch
    \/ AdvanceTime

    \/ \E w \in Wallets :
       \E delta \in -MaxTrade..MaxTrade :
       \E fee \in 0..MaxTotalFees :
          HookSwap(w, delta, fee)

    \/ ReachExpiry
    \/ HookSettle

    \/ PayFunder
    \/ ClaimCreator
    \/ PayTreasury
    \/ PayCommunity

    \/ \E allocation \in [Wallets -> 0..MaxTotalFees] :
          ProposeRoot(allocation)

    \/ VetoRoot
    \/ FinalizeRoot

    \/ \E w \in Wallets :
          ClaimAttested(w)

Next ==
    IF Enforcement = "HOOK" THEN HookNext ELSE ServerNext

\* ----------------------------------------------------------
\* Type correctness
\* ----------------------------------------------------------

TypeOK ==
    /\ state \in MarketStates
    /\ now \in Nat
    /\ expiry \in Nat

    /\ funded \in BOOLEAN
    /\ marketEnabled \in BOOLEAN

    /\ lpControlled \in BOOLEAN
    /\ lpWithdrawn \in BOOLEAN
    /\ settlementComplete \in BOOLEAN

    /\ poolInventory \in Nat
    /\ balances \in [Wallets -> Nat]

    /\ grossFeesObserved \in Nat
    /\ feePending \in Nat
    /\ feesCollected \in Nat

    /\ creatorOwed \in Nat
    /\ creatorPaid \in Nat

    /\ survivalReserve \in Nat
    /\ survivalOwed \in [Wallets -> Nat]
    /\ survivalPaid \in [Wallets -> Nat]

    /\ treasuryOwed \in Nat
    /\ treasuryPaid \in Nat

    /\ communityOwed \in Nat
    /\ communityPaid \in Nat

    /\ exposure \in [Wallets -> Nat]
    /\ rewardAllocated \in BOOLEAN

    /\ claimReceipts \subseteq Wallets
    /\ settlementAttempts \in Nat

    /\ randomnessCommitted \in BOOLEAN
    /\ haltedReason \in HaltReasons

    /\ principalLocked \in Nat
    /\ funderOwed \in Nat
    /\ funderPaid \in Nat
    /\ survivalFunded \in Nat
    /\ rootState \in RootStates
    /\ attested \in [Wallets -> Nat]
    /\ lastSwapAt \in Nat

\* ----------------------------------------------------------
\* Safety invariants
\* ----------------------------------------------------------

ExpiryImmutable ==
    expiry = InitialTime + ChosenDuration

ExpirySafety ==
    state = "LIVE" => now < expiry

NoTradingAfterExpiry ==
    marketEnabled => now < expiry

TradingRequiresLiquidity ==
    marketEnabled => lpControlled

NoEarlySettlement ==
    settlementComplete => now >= expiry

SingleSettlement ==
    settlementComplete =>
        /\ state = "EXPIRED"
        /\ lpWithdrawn
        /\ rewardAllocated
        /\ feePending = 0

NoLPAuthorityAfterWithdrawal ==
    lpWithdrawn => ~lpControlled

SettlementConsistency ==
    settlementComplete =>
        /\ lpWithdrawn
        /\ rewardAllocated

RewardCreatorExclusion ==
    /\ survivalOwed[Creator] = 0
    /\ survivalPaid[Creator] = 0

NoDoubleClaim ==
    \A w \in Wallets :
        w \in claimReceipts => survivalOwed[w] = 0

TokenConservation ==
    poolInventory + TotalWalletBalances = TotalTokenSupply

NoNegativeBalances ==
    /\ poolInventory >= 0
    /\ \A w \in Wallets : balances[w] >= 0

FeeObservationConservation ==
    grossFeesObserved = feePending + feesCollected

FeeConservation ==
    feesCollected =
        creatorOwed + creatorPaid
        + survivalReserve
        + TotalSurvivalOwed
        + TotalSurvivalPaid
        + treasuryOwed + treasuryPaid
        + communityOwed + communityPaid

RewardSolvency ==
    TotalSurvivalPaid + TotalSurvivalOwed + survivalReserve
        <= feesCollected

NoTradingInTerminalState ==
    state \in {"EXPIRED", "HALTED"} => ~marketEnabled

HaltedNoTrading ==
    state = "HALTED" => ~marketEnabled

NoExposureBeforeLive ==
    state \in {"CREATED", "FUNDING"} => TotalExposure = 0

RandomExpiryIntegrity ==
    ExpiryMode = "RANDOM" => randomnessCommitted

\* HOOK model. Each one is trivially true in the SERVER model.

\* Swaps are guarded by the clock alone, so this is not implied by
\* NoTradingAfterExpiry, which constrains a flag.
NoSwapAtOrAfterExpiry ==
    lastSwapAt < expiry

LiquidityLockedBeforeExpiry ==
    (funded /\ now < expiry) => (lpControlled /\ ~lpWithdrawn)

HookSettlesOnce ==
    /\ settlementAttempts <= 1
    /\ settlementAttempts = 1 => now >= expiry

\* LP principal goes to the funder and is never used for fees or rewards.
PrincipalConservation ==
    (Enforcement = "HOOK" /\ funded) =>
        principalLocked + funderOwed + funderPaid = InitialPrincipal

\* Holds for every root the attestor can publish, honest or not.
ClaimsWithinSurvivalReserve ==
    Enforcement = "HOOK" =>
        TotalSurvivalPaid + survivalReserve = survivalFunded

ClaimsFollowFinalRoot ==
    Enforcement = "HOOK" =>
        \A w \in Wallets :
            survivalPaid[w] > 0 =>
                /\ rootState = "FINAL"
                /\ w \in claimReceipts
                /\ survivalPaid[w] = attested[w]

AllInvariants ==
    /\ TypeOK
    /\ ExpiryImmutable
    /\ ExpirySafety
    /\ NoTradingAfterExpiry
    /\ TradingRequiresLiquidity
    /\ NoEarlySettlement
    /\ SingleSettlement
    /\ NoLPAuthorityAfterWithdrawal
    /\ SettlementConsistency
    /\ RewardCreatorExclusion
    /\ NoDoubleClaim
    /\ TokenConservation
    /\ NoNegativeBalances
    /\ FeeObservationConservation
    /\ FeeConservation
    /\ RewardSolvency
    /\ NoTradingInTerminalState
    /\ HaltedNoTrading
    /\ NoExposureBeforeLive
    /\ RandomExpiryIntegrity
    /\ NoSwapAtOrAfterExpiry
    /\ LiquidityLockedBeforeExpiry
    /\ HookSettlesOnce
    /\ PrincipalConservation
    /\ ClaimsWithinSurvivalReserve
    /\ ClaimsFollowFinalRoot

\* ----------------------------------------------------------
\* Temporal properties
\* ----------------------------------------------------------

Spec ==
    Init /\ [][Next]_vars

(*
  Fairness is restricted to the operational path. HALTED is deliberately
  not required to progress; a production model must define recovery.
*)
LiveSpec ==
    Init
    /\ [][Next]_vars
    /\ WF_vars(AdvanceTime)
    /\ WF_vars(ReachExpiry)
    /\ WF_vars(CollectFees)
    /\ WF_vars(BeginSettlement)
    /\ WF_vars(WithdrawControlledLiquidity)
    /\ WF_vars(AllocateSurvivalRewards)
    /\ WF_vars(FinalizeMarket)

(*
  Once settlement has begun, the market eventually completes settlement.
  This does not assert that a real chain, RPC provider or signing service
  stays available.
*)
ExpiryProgress ==
    (state = "EXPIRY_PENDING") ~> (state = "EXPIRED")

TimeProgress ==
    (state = "LIVE") ~> (state \in {"EXPIRY_PENDING", "HALTED"})

(*
  HOOK model. Fairness covers only the clock and one willing caller of each
  permissionless function. It assumes nothing about the attestor or guardian,
  so principal and the creator, treasury and community fees do not depend on
  them. Survival claims do, which is why no such property is stated for them.
*)
HookLiveSpec ==
    Init
    /\ [][Next]_vars
    /\ WF_vars(AdvanceTime)
    /\ WF_vars(ReachExpiry)
    /\ WF_vars(HookSettle)
    /\ WF_vars(PayFunder)
    /\ WF_vars(ClaimCreator)
    /\ WF_vars(PayTreasury)
    /\ WF_vars(PayCommunity)

HookPrincipalReturned ==
    (state = "LIVE") ~> (lpWithdrawn /\ funderPaid = InitialPrincipal)

HookFeesPaid ==
    (state = "LIVE") ~>
        (lpWithdrawn /\ creatorOwed = 0 /\ treasuryOwed = 0 /\ communityOwed = 0)

=======================================================
