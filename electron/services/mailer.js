const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');

// --- Gmail credentials ---
// NEVER hardcode real credentials here. These are loaded from environment
// variables, which main.js populates from a local .env file (see
// .env.example in the project root). The .env file must stay out of git —
// it's already covered by .gitignore below.
//
// HOW TO GENERATE A GMAIL "APP PASSWORD" (do this instead of using your
// real Gmail password, which Gmail won't accept for SMTP login anyway
// once 2-Step Verification is on):
//   1. Turn on 2-Step Verification: https://myaccount.google.com/security
//   2. Go to: https://myaccount.google.com/apppasswords
//   3. Create a new app password (name it e.g. "Universal Video Downloader").
//   4. Google shows a 16-character password like "abcd efgh ijkl mnop".
//   5. Remove the spaces and put it in your .env file as GMAIL_APP_PASS.
//   6. If a password ever leaks (e.g. pasted somewhere public), revoke it
//      on that same page and generate a new one — it costs nothing to rotate.
const GMAIL_USER = process.env.GMAIL_USER || '';
const GMAIL_APP_PASS = process.env.GMAIL_APP_PASS || '';

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  if (!GMAIL_USER || !GMAIL_APP_PASS) return null;

  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: GMAIL_USER,
      pass: GMAIL_APP_PASS,
    },
  });
  return transporter;
}

/**
 * Sends a bug/feedback report by email, attaching the user's selected file
 * (if any) plus the app's rolling log file (if it exists).
 *
 * @param {{issueType: string, description: string, filePath?: string, logFilePath?: string}} report
 */
async function sendReport({ issueType, description, filePath, logFilePath }) {
  const mailer = getTransporter();
  if (!mailer) {
    throw new Error(
      'Email is not configured. Set GMAIL_USER and GMAIL_APP_PASS in your .env file.'
    );
  }

  const attachments = [];

  if (filePath && fs.existsSync(filePath)) {
    attachments.push({ filename: path.basename(filePath), path: filePath });
  }

  if (logFilePath && fs.existsSync(logFilePath)) {
    attachments.push({ filename: 'app.log', path: logFilePath });
  }

  await mailer.sendMail({
    from: `"Bug Reporter" <${GMAIL_USER}>`,
    to: GMAIL_USER, // reports land in your own inbox; point this at a support address if you have one
    subject: `[${issueType}] Universal Video Downloader — Report`,
    text: [
      `Issue Type: ${issueType}`,
      '',
      'Description:',
      description || '(none provided)',
    ].join('\n'),
    attachments,
  });
}

module.exports = { sendReport };
