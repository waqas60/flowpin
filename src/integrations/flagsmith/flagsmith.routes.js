import { Router } from "express";
import { getProjectFlags } from "./flagsmith.service.js";

const router = Router();

router.get("/flags", async (req, res) => {
  try {
    const data = await getProjectFlags();
    res.status(200).json({ status: "success", data });
  } catch (err) {
    res.status(err.status ?? 500).json({
      status: "error",
      message: err.message,
    });
  }
});

export default router;