import { compressImage, resizeImage } from "@/models/imageOps";
import { serveJobs } from "./serve";

serveJobs({ compressImage, resizeImage });
