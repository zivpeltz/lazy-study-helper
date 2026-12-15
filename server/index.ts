// `npm start` / `npm run serve`: run the server and (with --open) open it in the browser.
import { PORT, DATA_DIR } from "./config.ts";
import { startServer } from "./app.ts";

startServer(PORT).then(
  async (port) => {
    const url = `http://localhost:${port}`;
    console.log(`\n  📚 Lazy Study Helper running at ${url}\n     data: ${DATA_DIR}\n`);
    if (process.argv.includes("--open")) {
      const { default: open } = await import("open");
      open(url).catch(() => {});
    }
  },
  (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") console.error(`Port ${PORT} is in use. Set LSH_PORT to another port, or close the other copy.`);
    else console.error(err);
    process.exit(1);
  },
);
