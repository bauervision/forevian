# Forevian Agent Instructions

Read the current `C:\Bauer\Bauervision-Standards\AGENTS.md`, and follow its standards.

## Local Application Context

- **Application:** Forevian (`forevian`)
- **Repository:** `bauervision/forevian`
- **Development branch:** `dev` (leave merges to `master` and production rollouts to the operator)
- **Package manager:** `pnpm` (pinned in `package.json`)
- **Reserved local port block:** `4000–4007` (`4001` dev, `4002` agentTest, `4003–4007` Firebase emulators) — see `C:\Bauer\Bauervision-Standards\applications.json`
- **Target hosting:** Firebase App Hosting (`forevian-906de`)
- **Quality gate:** `pnpm verify` must pass before pushing application changes.
