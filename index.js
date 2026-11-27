import "dotenv/config";
import express from "express"
import flagsmithRouter from "./src/integrations/flagsmith/flagsmith.routes.js";
const app = express()

app.get("/health", (req, res) => {
    res.status(200).json({
            "status": "success",
            "message": "FlagPin backend is running"
    })
});

app.use("/api/integrations/flagsmith", flagsmithRouter);

app.listen(3000)