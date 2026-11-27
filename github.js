
import { config } from "dotenv";
config();

import { Octokit } from "octokit";
import fs from "node:fs";
import { createAppAuth } from "@octokit/auth-app";

async function connectGitHub() {
  const privateKey = fs.readFileSync(
    process.env.GITHUB_PRIVATE_KEY_PATH,
    "utf8"
  );

  const appOctokit = new Octokit({
    authStrategy: createAppAuth,
    auth: {
      appId: process.env.GITHUB_APP_ID,
      privateKey,
    },
  });

  const installationAuth = await appOctokit.auth({
    type: "installation",
    installationId: Number(process.env.GITHUB_INSTALLATION_ID),
  });

  console.log("GitHub authentication successful!");

  return new Octokit({
    auth: installationAuth.token,
  });
}

export default connectGitHub;
