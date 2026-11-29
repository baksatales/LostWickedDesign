import express, { type Express, type Request, type Response, type NextFunction } from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { razorpayWebhook } from "./routes/payments-webhook";
import { logger } from "./lib/logger";
import { HttpError } from "./lib/supabase";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.disable("x-powered-by");
app.set("trust proxy", 1);
const allowedOrigins = process.env["CORS_ORIGIN"]
  ? process.env["CORS_ORIGIN"].split(",").map(o => o.trim())
  : false;
app.use(cors({ origin: allowedOrigins }));
// Razorpay signs the exact raw bytes, so this route must see the body before JSON parsing.
app.post("/api/payments/razorpay/webhook", express.raw({ type: () => true, limit: "1mb" }), (req, res, next) => {
  razorpayWebhook(req, res).catch(next);
});
app.use(express.json({ limit: "220kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

// API answers change with every sale, price or setting: never let a browser or a
// hosting cache (e.g. Hostinger's) keep a copy. A route may still set its own policy.
app.use("/api", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
app.use("/api", router);
app.use("/api", (_req, res) => { res.status(404).json({ error: "This action is not available." }); });

// Single-app hosting (e.g. Hostinger): also serve the built storefront when it exists.
// Override the location with STATIC_DIR; on Replit/Vercel the folder is absent and this is skipped.
const staticDir = process.env["STATIC_DIR"]
  ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../baksa-tales/dist/public");
if (existsSync(path.join(staticDir, "index.html"))) {
  // Versioned build files (assets/name-HASH.js) never change: keep them a year. Other files
  // (images) for an hour. The page itself is always re-checked, so a new deploy shows at once.
  app.use(express.static(staticDir, {
    index: false, maxAge: "1h",
    setHeaders: (res, file) => {
      if (/[\\/]assets[\\/][^\\/]+-[A-Za-z0-9_-]{8,}\.(js|css|woff2?)$/.test(file)) res.set("Cache-Control", "public, max-age=31536000, immutable");
      else if (file.endsWith(".html")) res.set("Cache-Control", "no-cache");
    },
  }));
  app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
    res.set("Cache-Control", "no-cache");
    res.sendFile(path.join(staticDir, "index.html"));
  });
  logger.info("Serving storefront from built files");
}
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) { res.status(err.status).json({ error: err.message }); return; }
  if ("type" in err && err.type === "entity.too.large") {
    res.status(413).json({ error: "This content is too large. Use hosted image URLs instead of embedded image data. Your changes have not been saved." }); return;
  }
  if (err instanceof SyntaxError && "body" in err) { res.status(400).json({ error: "The submitted data could not be read." }); return; }
  req.log.error({ errorName: err.name }, "API action failed");
  res.status(500).json({ error: "Something went wrong. Please try again; this action has not been confirmed." });
});

export default app;
