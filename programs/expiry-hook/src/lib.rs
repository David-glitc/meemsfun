//! MEEMS expiry hook — zero-alloc `no_std` Pinocchio implementation.
//!
//! Optimized for minimal `.so` binary size (lowest mainnet rent) and minimal Compute Units (CU)
//! on the transfer hot path (`execute`):
//! - Zero heap allocator (`no_allocator!`), zero `core::fmt`, zero `solana-program` / `spl-*` crates.
//! - Stores `[expiry_le: i64 (8B), bump: u8 (1B)]` in the expiry PDA so `execute` verifies the PDA
//!   with a single `create_program_address` call instead of looping `find_program_address`.
//! - Writes the exact 51-byte SPL TLV `ExtraAccountMetaList` directly from a static constant.
//!
//! Unaudited prototype. See docs/08-open-decisions.md (D21) and docs/12-onchain-expiry-kill.md.

#![no_std]

use pinocchio::{
    account_info::AccountInfo,
    cpi::invoke_signed,
    instruction::{AccountMeta, Instruction, Seed, Signer},
    no_allocator,
    program_entrypoint,
    program_error::ProgramError,
    pubkey::{checked_create_program_address, find_program_address, Pubkey},
    sysvars::{clock::Clock, rent::Rent, Sysvar},
    ProgramResult,
};

#[cfg(not(feature = "no-entrypoint"))]
program_entrypoint!(process_instruction);
#[cfg(not(feature = "no-entrypoint"))]
no_allocator!();

// No code path here can panic (every index is bounds-checked first); if one ever did, the loop
// fails the transaction when its compute budget runs out. Noted for the audit.
#[cfg(all(not(feature = "no-entrypoint"), target_os = "solana"))]
#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    loop {}
}

pub const EXPIRY_SEED: &[u8] = b"expiry";
pub const EXTRA_METAS_SEED: &[u8] = b"extra-account-metas";

/// Our own instruction tag, outside the 8-byte SPL Transfer Hook discriminators:
/// `[0xEE, expiry_i64_le (8 bytes)]` (9 bytes total).
pub const SET_EXPIRY_TAG: u8 = 0xEE;

/// SHA-256("spl-transfer-hook-interface:execute")[..8].
pub const EXECUTE_DISCRIMINATOR: [u8; 8] = [105, 37, 101, 197, 75, 251, 102, 26];

/// System program ID (all zeros).
const SYSTEM_PROGRAM_ID: Pubkey = [0u8; 32];

/// Exact 51-byte SPL TLV `ExtraAccountMetaList` for 1 PDA seed entry:
/// - `[0..8]`:   `ExecuteInstruction` discriminator (`[105, 37, 101, 197, 75, 251, 102, 26]`)
/// - `[8..12]`:  TLV length `39u32` LE (`4` count + `35` one `ExtraAccountMeta`)
/// - `[12..16]`: `PodSlice` count `1u32` LE
/// - `[16]`:     `discriminator = 1` (PDA derived from `program_id`)
/// - `[17..49]`: `address_config` (32 bytes):
///               - Seed 0: `Literal` (tag `1`), len `6`, `"expiry"`
///               - Seed 1: `AccountKey` (tag `3`), account index `1` (`mint`)
///               - Remaining 22 bytes: `0`
/// - `[49]`:     `is_signer = 0`
/// - `[50]`:     `is_writable = 0`
pub const EXTRA_METAS_TLV: [u8; 51] = [
    105, 37, 101, 197, 75, 251, 102, 26, // Execute discriminator
    39, 0, 0, 0, // TLV length = 39
    1, 0, 0, 0, // 1 ExtraAccountMeta
    1, // discriminator = 1 (PDA)
    1, 6, b'e', b'x', b'p', b'i', b'r', b'y', // Seed::Literal("expiry")
    3, 1, // Seed::AccountKey { index: 1 } (mint)
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // padding (22B)
    0, // is_signer = false
    0, // is_writable = false
];

/// Expiry PDA layout: `[expiry_le: 8 bytes, bump: 1 byte]`.
pub const RECORD_SIZE: usize = 9;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
pub enum HookError {
    Expired = 0x4D45_0001,
    NotSigner = 0x4D45_0002,
    WrongExpiryAccount = 0x4D45_0003,
    AlreadySet = 0x4D45_0004,
}

impl From<HookError> for ProgramError {
    #[inline(always)]
    fn from(e: HookError) -> Self {
        ProgramError::Custom(e as u32)
    }
}

#[inline(always)]
pub fn process_instruction(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Hot path first: Token-2022 `Execute` is 16 bytes (`[8B disc, 8B amount]`) on every transfer.
    if data.len() >= 8 && data[..8] == EXECUTE_DISCRIMINATOR {
        return execute(program_id, accounts);
    }
    if data.len() == 9 && data[0] == SET_EXPIRY_TAG {
        let mut buf = [0u8; 8];
        buf.copy_from_slice(&data[1..9]);
        return set_expiry(program_id, accounts, i64::from_le_bytes(buf));
    }
    Err(ProgramError::InvalidInstructionData)
}

/// Hot path: runs on every Token-2022 transfer.
/// Accounts passed by Token-2022:
/// `[0] source, [1] mint, [2] destination, [3] owner, [4] extra-account-metas, [5] expiry record`
#[inline(always)]
fn execute(program_id: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    if accounts.len() < 6 {
        return Err(ProgramError::NotEnoughAccountKeys);
    }
    // SAFETY: bounds checked above (`accounts.len() >= 6`).
    let mint = unsafe { accounts.get_unchecked(1) };
    let record = unsafe { accounts.get_unchecked(5) };

    if !record.is_owned_by(program_id) {
        return Err(HookError::WrongExpiryAccount.into());
    }

    // Borrow account data once; read `[expiry_i64_le (0..8), bump (8)]`.
    let (expiry, bump) = {
        let bytes = record.try_borrow_data()?;
        if bytes.len() < RECORD_SIZE {
            return Err(ProgramError::InvalidAccountData);
        }
        let mut exp_bytes = [0u8; 8];
        exp_bytes.copy_from_slice(&bytes[..8]);
        (i64::from_le_bytes(exp_bytes), bytes[8])
    };

    // Single SHA-256 PDA check (saves ~1,500+ CU vs find_program_address on every transfer).
    let bump_slice = [bump];
    let expected = checked_create_program_address(
        &[EXPIRY_SEED, mint.key(), &bump_slice],
        program_id,
    )
    .map_err(|_| ProgramError::from(HookError::WrongExpiryAccount))?;

    if record.key() != &expected {
        return Err(HookError::WrongExpiryAccount.into());
    }

    if Clock::get()?.unix_timestamp >= expiry {
        return Err(HookError::Expired.into());
    }
    Ok(())
}

/// Cold path (once per launch): creates the `extra-account-metas` PDA (51B) and `expiry` PDA (9B).
/// Accounts: `[0] payer (signer, writable), [1] mint (signer), [2] metas (writable), [3] record (writable), [4] system`
#[cold]
fn set_expiry(program_id: &Pubkey, accounts: &[AccountInfo], expiry: i64) -> ProgramResult {
    if accounts.len() < 5 {
        return Err(ProgramError::NotEnoughAccountKeys);
    }
    let payer = &accounts[0];
    let mint = &accounts[1];
    let metas = &accounts[2];
    let record = &accounts[3];
    let system = &accounts[4];

    // Only whoever holds the mint's key may set its stop time, so nobody who sees a launch in
    // flight can set it first. The mint already signs the launch transaction.
    if !payer.is_signer() || !mint.is_signer() {
        return Err(HookError::NotSigner.into());
    }

    let (metas_key, metas_bump) = find_program_address(&[EXTRA_METAS_SEED, mint.key()], program_id);
    let (record_key, record_bump) = find_program_address(&[EXPIRY_SEED, mint.key()], program_id);
    if metas.key() != &metas_key || record.key() != &record_key {
        return Err(HookError::WrongExpiryAccount.into());
    }
    // Audit fix (2026-12-22): "already set" means we own it. Lamports alone prove nothing: anyone
    // can send a few to a PDA ahead of the launch to make account creation fail.
    if record.is_owned_by(program_id) || metas.is_owned_by(program_id) {
        return Err(HookError::AlreadySet.into());
    }

    let rent = Rent::get()?;
    let metas_bump_slice = [metas_bump];
    let record_bump_slice = [record_bump];

    create_pda(
        program_id,
        &rent,
        payer,
        metas,
        system,
        EXTRA_METAS_TLV.len(),
        &[
            Seed::from(EXTRA_METAS_SEED),
            Seed::from(mint.key().as_ref()),
            Seed::from(&metas_bump_slice),
        ],
    )?;
    create_pda(
        program_id,
        &rent,
        payer,
        record,
        system,
        RECORD_SIZE,
        &[
            Seed::from(EXPIRY_SEED),
            Seed::from(mint.key().as_ref()),
            Seed::from(&record_bump_slice),
        ],
    )?;

    metas.try_borrow_mut_data()?.copy_from_slice(&EXTRA_METAS_TLV);
    {
        let mut dst = record.try_borrow_mut_data()?;
        dst[..8].copy_from_slice(&expiry.to_le_bytes());
        dst[8] = record_bump;
    }
    Ok(())
}

/// System program instruction opcodes used here.
const SYS_CREATE_ACCOUNT: u32 = 0;
const SYS_ASSIGN: u32 = 1;
const SYS_TRANSFER: u32 = 2;
const SYS_ALLOCATE: u32 = 8;

/// Creates a PDA owned by this program, rent-exempt, of `space` bytes. If someone already sent the
/// address lamports, it tops it up, allocates and assigns it instead, so a pre-funded address
/// cannot block a launch.
#[inline(never)]
fn create_pda(
    owner: &Pubkey,
    rent: &Rent,
    payer: &AccountInfo,
    target: &AccountInfo,
    system: &AccountInfo,
    space: usize,
    seeds: &[Seed],
) -> ProgramResult {
    if system.key() != &SYSTEM_PROGRAM_ID {
        return Err(ProgramError::IncorrectProgramId);
    }
    let needed = rent.minimum_balance(space);
    let signer = [Signer::from(seeds)];
    let held = target.lamports();

    if held == 0 {
        let mut data = [0u8; 52];
        data[0..4].copy_from_slice(&SYS_CREATE_ACCOUNT.to_le_bytes());
        data[4..12].copy_from_slice(&needed.to_le_bytes());
        data[12..20].copy_from_slice(&(space as u64).to_le_bytes());
        data[20..52].copy_from_slice(owner);
        let metas = [
            AccountMeta::writable_signer(payer.key()),
            AccountMeta::writable_signer(target.key()),
        ];
        let ix = Instruction { program_id: &SYSTEM_PROGRAM_ID, accounts: &metas, data: &data };
        return invoke_signed(&ix, &[payer, target], &signer);
    }

    // Pre-funded: it must still be a plain, empty system account.
    if !target.is_owned_by(&SYSTEM_PROGRAM_ID) || target.data_len() != 0 {
        return Err(HookError::WrongExpiryAccount.into());
    }
    if held < needed {
        let mut data = [0u8; 12];
        data[0..4].copy_from_slice(&SYS_TRANSFER.to_le_bytes());
        data[4..12].copy_from_slice(&(needed - held).to_le_bytes());
        let metas = [AccountMeta::writable_signer(payer.key()), AccountMeta::writable(target.key())];
        let ix = Instruction { program_id: &SYSTEM_PROGRAM_ID, accounts: &metas, data: &data };
        invoke_signed(&ix, &[payer, target], &[])?;
    }
    {
        let mut data = [0u8; 12];
        data[0..4].copy_from_slice(&SYS_ALLOCATE.to_le_bytes());
        data[4..12].copy_from_slice(&(space as u64).to_le_bytes());
        let metas = [AccountMeta::writable_signer(target.key())];
        let ix = Instruction { program_id: &SYSTEM_PROGRAM_ID, accounts: &metas, data: &data };
        invoke_signed(&ix, &[target], &signer)?;
    }
    let mut data = [0u8; 36];
    data[0..4].copy_from_slice(&SYS_ASSIGN.to_le_bytes());
    data[4..36].copy_from_slice(owner);
    let metas = [AccountMeta::writable_signer(target.key())];
    let ix = Instruction { program_id: &SYSTEM_PROGRAM_ID, accounts: &metas, data: &data };
    invoke_signed(&ix, &[target], &signer)
}
