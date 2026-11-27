import "dotenv/config";
import express from "express"
const app = express()

app.get("/health", (req, res) => {
    res.status(200).json({
            "status": "success",
            "message": "FlagPin backend is running"
    })
});

app.listen(3000)
