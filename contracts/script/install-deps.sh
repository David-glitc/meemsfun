#!/usr/bin/env bash
# Fetches the pinned Solidity dependencies into contracts/lib (git-ignored).
# Pins are full commit hashes, so a moved tag cannot change what gets compiled.
set -euo pipefail

cd "$(dirname "$0")/.."

fetch() { # name url commit
  local dir="lib/$1"
  if [ -d "$dir/.git" ] && [ "$(git -C "$dir" rev-parse HEAD)" = "$3" ]; then
    echo "deps: $1 already at $3"
    return
  fi
  rm -rf "$dir"
  mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" fetch -q --depth 1 "$2" "$3"
  git -C "$dir" checkout -q FETCH_HEAD
  echo "deps: $1 at $3"
}

# Uniswap v4-core v4.0.0, the release behind the deployed PoolManagers.
fetch v4-core https://github.com/Uniswap/v4-core e50237c43811bd9b526eff40f26772152a42daba
# The exact solmate commit v4-core v4.0.0 pins as its own submodule.
fetch solmate https://github.com/transmissions11/solmate 4b47a19038b798b4a33d9749d25e570443520647
# OpenZeppelin Contracts v5.6.1: ERC20, SafeERC20, MerkleProof, ReentrancyGuard.
fetch openzeppelin-contracts https://github.com/OpenZeppelin/openzeppelin-contracts 5fd1781b1454fd1ef8e722282f86f9293cacf256
# forge-std v1.9.7, tests and scripts only.
fetch forge-std https://github.com/foundry-rs/forge-std 77041d2ce690e692d6e03cc812b57d1ddaa4d505
