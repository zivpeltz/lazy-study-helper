# End-to-end tests

The built web app against the real server, with fake AI (`LSH_MOCK_AI=1`) and a generated sample course
(`scripts/make-sample.ts`) in `.e2e/data`. Never point them at a real library.

- `npm run test:e2e` runs every test in Chromium and WebKit.
- `npm run test:e2e -- --project=chromium` runs one browser.
- `npm run test:e2e:container -- --project=webkit` runs inside Playwright's Ubuntu image (podman or docker),
  for systems where Playwright's WebKit can't start, such as Fedora. It runs two tests at a time; with more,
  browsers in the container crash.

`global-setup.ts` creates the course through the API and explains slide 3; tests read its ids from
`.e2e/state.json` through the `state` fixture. The server runs on port 4327.

Unit tests (`npm test`, in `tests/unit`) cover the shared study logic and the web data layer without a browser.
