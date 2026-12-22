# Documentation rules

Normative.

## 1. Documents are specifications

- Use RFC 2119 terms precisely: **MUST**, **MUST NOT**, **SHOULD**, **MAY**.
- Separate normative requirements from rationale. Rationale goes in a "Why" section or a decision record.
- State the trust level and the version a document applies to.
- Mark documents as `Draft`, `Accepted` or `Superseded`. Do not silently rewrite an accepted decision; supersede it.
- Every quantitative claim has a source, a derivation or an explicit "assumption".

## 2. Claims discipline

- Never claim a guarantee the mechanism cannot enforce.
- Distinguish pool expiry from token destruction and from market extinction.
- Distinguish verification of content integrity from provenance, ownership or legality.
- Distinguish an audit from a proof.
- If a number is illustrative, say so next to the number.

## 3. Structure

Each protocol document answers, in order:

1. What is true?
2. What is the mechanism?
3. What can fail?
4. What is explicitly out of scope?

Prefer tables and state machines over prose for transitions and allocations.

## 4. Diagrams

- ASCII diagrams are acceptable and preferred for small flows.
- Every diagram has a caption and a legend for uncommon symbols.
- A diagram must match the normative text. If they diverge, fix the diagram in the same change.

## 5. Decision records

Use `docs/08-open-decisions.md` for unresolved choices. A closed decision records:

- context
- options considered
- decision
- consequences and reversal cost
- date and owner

Do not leave an important choice implicit in code.

## 6. Maintenance

- A change to behaviour updates the relevant document in the same pull request.
- Dead links, stale version numbers and obsolete parameters are defects.
- The README's repository map stays accurate.
- Do not duplicate a rule across documents. Link to the single source.
