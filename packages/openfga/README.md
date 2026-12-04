# @fgakit/openfga

An adapter for an existing, model-pinned OpenFGA client. Keep the client and its credentials on your server. An app that supports owner revocation or demotion must provide an owner lock shared by every writer.

Role changes write the new tuple and delete the old one in a single OpenFGA transaction. To enable access paths, pass `explanations: { authorizationModelId }` and opt in per resource in your share policy. The engine decides access. Unsupported rules and bounded traversals can return an incomplete explanation.

See [the integration guide](https://github.com/samsonllam/fgakit/blob/main/docs/INTEGRATION.md).
