# Contributing to K Winners Club

Thank you for your interest in contributing to **K Winners Club**.

K Winners Club is a client-side educational casino and probability simulator. It uses virtual KSh credits only. It does not accept real-money deposits, process withdrawals, connect to payment gateways, or provide real gambling services.

## Development principles

- Keep all game outcomes and wallet activity within the local demo simulation.
- Preserve the Kenyan localization: KSh currency formatting, `en-KE` locale, Kenyan city names, and the K Winners Club visual identity.
- Do not introduce real-money payment integrations or claim that virtual credits have cash value.
- Preserve existing game routes and stored-session compatibility unless a migration is deliberately designed.
- Keep game mathematics and payout descriptions consistent with the implementation.
- Run the TypeScript and Vite production build before submitting changes.

## Local development

```bash
npm install
npm run dev
npm run build
```

Please describe the files changed, the behaviour affected, and the checks you ran in each pull request.
