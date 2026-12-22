## Summary

<!-- One or two sentences. What changed and why? -->

## Trust level

<!-- Which level does this change touch, and does any claim change? -->

- [ ] `SERVER_MANAGED`
- [ ] `ONCHAIN_ENFORCED`
- [ ] `PROTOCOL_SETTLED`
- [ ] Documentation / tooling only

## Checklist

- [ ] Matches the normative docs, or updates them in this change
- [ ] `bun run check` passes
- [ ] Financial changes state the accounting identity they preserve
- [ ] New transitions/invariants have a TLA+ counterpart and a TLC run
- [ ] No claim is stronger than the trust level supports
- [ ] No secret, key or signed transaction in the diff
- [ ] User-facing changes use design tokens and pass accessibility rules
- [ ] No new dependency without a reason and a removal path

## Risk

<!-- What can fail? How is it detected and reversed? -->
