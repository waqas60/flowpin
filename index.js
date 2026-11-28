import "dotenv/config";
import cors from "cors";
import express from "express";
import { pathToFileURL } from "node:url";
import { createFlagsmithRouter } from "./routes/flagsmith.routes.js";
import {
  errorMiddleware,
  notFoundMiddleware,
} from "./middlewares/error.middleware.js";
import { flagsmithService as defaultFlagsmithService } from "./services/flagsmith.service.js";

/**
 * Creates and configures the Express application.
 */
export function createApp({ flagsmithService = defaultFlagsmithService } = {}) {
  const app = express();

  app.use(cors());
  app.use(express.json());

  app.get("/health", (req, res) => {
    res.status(200).json({
      status: "success",
      message: "FlagPin backend is running",
    });
  });

  app.use("/api/integrations/flagsmith", createFlagsmithRouter(flagsmithService));

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

const app = createApp();

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port);
}

export default app;
