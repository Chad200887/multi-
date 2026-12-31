# Forever Images

Type a description, press **Generate forever**, and new variations keep arriving until you press **Stop** or close the tab.

```bash
npm start
```

Then open http://localhost:3000. Needs Node 20.11 or newer; there is nothing to install.

- Images come from [Pollinations](https://pollinations.ai)' free, keyless endpoint. Your prompts are sent to that service. Its limits can change and free images may carry a logo.
- One image is requested every 45 seconds at most (`INTERVAL_MS` changes this).
- Every image is saved in `gallery/`. Nothing is deleted automatically, so clear it out now and then.
- The server only listens on your own computer. Do not expose it publicly as is; it has no login.

Run the tests with `npm test`.
