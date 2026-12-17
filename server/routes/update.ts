import { Router } from "express";
import { h } from "./util.ts";
import { checkForUpdate, startUpdate, updateStatus } from "../update.ts";

export const updateRouter = Router();

updateRouter.get("/", h(async (req, res) => res.json(await checkForUpdate(req.query.force === "1"))));
updateRouter.get("/status", h((_req, res) => res.json(updateStatus())));
updateRouter.post("/install", h((_req, res) => res.json(startUpdate())));
