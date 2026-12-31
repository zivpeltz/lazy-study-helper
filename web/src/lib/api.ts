// Where the screens get their data. They import from here, never from a particular source.
import { serverSource } from "./data/server";
import type { DataSource } from "./data/types";

export const api: DataSource = serverSource;

/** What this version of the app can do. */
export const can = api.capabilities;

/** Work that runs in the background exists only where explaining or adding files does. */
export const hasJobs = can.explain || can.upload || can.driveImport;

export { ApiError } from "./data/types";
export type { AnswerPatch, Capabilities, CourseDetail, DataSource, DocDetail, ExplainedList, LoadedImage, PageImageRequest } from "./data/types";
