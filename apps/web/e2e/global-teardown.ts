import { copyFileSync, existsSync, rmSync } from "node:fs";
import { deploymentBackup, deploymentFile } from "./global-setup";

export default async function globalTeardown() {
  if (existsSync(deploymentBackup)) {
    copyFileSync(deploymentBackup, deploymentFile); // leave the tracked deployment file untouched
    rmSync(deploymentBackup);
  }
}
