const Octokit = require('@octokit/rest');
const fs = require('fs');

const octokit = new Octokit({
  auth: `token ${process.env.GITHUB_TOKEN}`
});

let commentKey = '<!-- APIDifferComment -->';
// GitHub rejects comment bodies longer than this.
const MAX_COMMENT_LENGTH = 65536;
const FENCE = '```\n';

async function run() {
  let pr;
  // If we aren't running on a PR commit, double check if this is a branch created for a fork. If so, we'll need to
  // comment the build link on the fork.
  if (!process.env.CIRCLE_PULL_REQUEST) {
    try {
      const commit = await octokit.git.getCommit({
        owner: 'adobe',
        repo: 'react-spectrum',
        commit_sha: process.env.CIRCLE_SHA1
      });

      // Check if it is a merge commit from the github "Branch from fork action"
      if (
        commit &&
        commit.data?.parents?.length === 2 &&
        commit.data.message.indexOf('Merge') > -1
      ) {
        // Unfortunately listPullRequestsAssociatedWithCommit doesn't return fork prs so have to use search api
        // to find the fork PR the original commit lives in
        const forkHeadCommit = commit.data.parents[1].sha;
        const searchRes = await octokit.search.issuesAndPullRequests({
          q: `${forkHeadCommit}+repo:adobe/react-spectrum+is:pr+is:open`
        });

        // Look for a PR that is from a fork and has a matching head commit as the current branch
        const pullNumbers = searchRes.data.items
          .filter(i => i.pull_request !== undefined)
          .map(j => j.number);
        for (let pull_number of pullNumbers) {
          const {data} = await octokit.pulls.get({
            owner: 'adobe',
            repo: 'react-spectrum',
            pull_number
          });
          if (
            data &&
            data.head.repo.full_name !== 'adobe/react-spectrum' &&
            data.head.sha === forkHeadCommit
          ) {
            pr = pull_number;
            break;
          }
        }
      }
    } catch (error) {
      console.error(error);
    }
  } else {
    pr = process.env.CIRCLE_PULL_REQUEST.split('/').pop();
  }

  if (pr != null) {
    let commentId = await findDifferComment(pr);
    let diffs;
    try {
      diffs = fs.readFileSync('/tmp/dist/ts-diff.txt', 'utf8');
    } catch (e) {
      console.log('No TS Diff output to run on.');
      return;
    }
    if (diffs.length > 0) {
      if (commentId != null) {
        // delete existing comment
        await octokit.issues.deleteComment({
          owner: 'adobe',
          repo: 'react-spectrum',
          comment_id: commentId
        });
      }
      // create new comment
      await octokit.issues.createComment({
        owner: 'adobe',
        repo: 'react-spectrum',
        issue_number: pr,
        body: commentBody(diffs)
      });
    } else if (commentId != null) {
      // delete existing comment, it no longer applies
      await octokit.issues.deleteComment({
        owner: 'adobe',
        repo: 'react-spectrum',
        comment_id: commentId
      });
    }
  }
}

function commentBody(diffs) {
  let header = `${commentKey}## API Changes\n`;
  let body = `${header}${diffs}\n`;
  if (body.length <= MAX_COMMENT_LENGTH) {
    return body;
  }

  let workflow = `https://app.circleci.com/pipelines/workflows/${process.env.CIRCLE_WORKFLOW_ID}`;
  let note = `> [!WARNING]
> These API changes are too long for a comment, so they are cut off. The full report is the \`ts-diff.txt\` artifact of the \`ts-diff\` job in [this CircleCI workflow](${workflow}).

`;
  let limit = MAX_COMMENT_LENGTH - header.length - note.length - 1;
  return `${header}${note}${truncateReport(diffs, limit)}\n`;
}

// Cuts the report to at most `limit` characters: before a `###` or `####`
// heading, unless that drops more than half of the space, otherwise at a line
// break, closing any code fence left open.
function truncateReport(report, limit) {
  let heading = 0;
  let line = 0;
  let lineInFence = false;
  let inFence = false;
  let offset = 0;
  for (let text of report.split('\n')) {
    if (offset > limit) {
      break;
    }
    if (!inFence && /^#{3,4} /.test(text)) {
      heading = offset;
    }
    if (offset + (inFence ? FENCE.length : 0) <= limit) {
      line = offset;
      lineInFence = inFence;
    }
    if (text.startsWith('```')) {
      inFence = !inFence;
    }
    offset += text.length + 1;
  }

  if (heading >= limit / 2) {
    return report.slice(0, heading);
  }
  return report.slice(0, line) + (lineInFence ? FENCE : '');
}

async function findDifferComment(pr, page = 1) {
  let comments = null;
  try {
    comments = await octokit.issues.listComments({
      owner: 'adobe',
      repo: 'react-spectrum',
      issue_number: pr,
      page
    });
  } catch (err) {
    console.log(err);
    return null;
  }

  let commentId;
  for (let comment of comments.data) {
    if (comment.body.includes(commentKey)) {
      commentId = comment.id;
      break;
    }
  }
  // default results per page is 30
  if (commentId == null && comments.data.length === 30) {
    commentId = await findDifferComment(pr, page + 1);
  }
  return commentId;
}

module.exports = {commentBody};

if (require.main === module) {
  run();
}
