# @fgakit/react

React hooks for your app's fgakit routes. Use `ShareProvider` with `createShareClient`, then call `useCan`, `useAccess`, `useSubjectSearch`, `useGrant`, `useChangeRole`, `useRevoke`, or `useExplanation`. `<Can>` shows or disables UI; always enforce permissions again on the server. Hooks keep their previous data while they refresh.

For ready-made components, add the shadcn registry items, for example `npx shadcn@latest add https://samsonllam.github.io/fgakit/r/share-dialog.json`.

See [the integration guide](https://github.com/samsonllam/fgakit/blob/main/docs/INTEGRATION.md).
