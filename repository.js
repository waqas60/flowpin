
import { config } from "dotenv";
config();

import connectGitHub from "./github.js";

async function getRepositoryInfo() {
  const octokit = await connectGitHub();

  const owner = process.env.GITHUB_OWNER;
  const repo = process.env.GITHUB_REPO;

  const repository = await octokit.request(
    "GET /repos/{owner}/{repo}",
    { owner, repo }
  );

  const commits = await octokit.request(
    "GET /repos/{owner}/{repo}/commits",
    {
      owner,
      repo,
      per_page: 1,
    }
  );

  console.log({
    name: repository.data.name,
    owner: repository.data.owner.login,
    defaultBranch: repository.data.default_branch,
    latestCommitSHA: commits.data[0]?.sha ?? null,
  });
}

getRepositoryInfo().catch((error) => {
  console.error("GitHub operation failed:", error.message);
});
