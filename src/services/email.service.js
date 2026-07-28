import nodemailer from 'nodemailer';

let transporter;

function getTransporter() {
  if (transporter) return transporter;

  if (process.env.EMAIL_TRANSPORT === 'json') {
    transporter = nodemailer.createTransport({ jsonTransport: true });
    return transporter;
  }

  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw new Error('Email delivery is not configured. Set SMTP_USER and SMTP_PASS.');
  }

  const options = process.env.SMTP_SERVICE
    ? { service: process.env.SMTP_SERVICE }
    : {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        requireTLS: process.env.SMTP_SECURE !== 'true',
      };

  transporter = nodemailer.createTransport({
    ...options,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transporter;
}

function escapeHtml(value) {
  return value.replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
  })[character]);
}

export async function sendVerificationEmail({ email, firstName, token }) {
  const verificationUrl = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/verify-email?token=${encodeURIComponent(token)}`;
  try {
    return await getTransporter().sendMail({
      from: process.env.EMAIL_FROM || process.env.SMTP_USER || 'Healthy Support <no-reply@healthysupport.local>',
      to: email,
      subject: 'Verify your Healthy Support email',
      text: `Hi ${firstName},\n\nVerify your email to finish creating your Healthy Support account:\n${verificationUrl}\n\nThis link expires in 24 hours. If you did not create this account, you can ignore this email.`,
      html: `<p>Hi ${escapeHtml(firstName)},</p><p>Verify your email to finish creating your Healthy Support account.</p><p><a href="${verificationUrl}">Verify my email</a></p><p>This link expires in 24 hours. If you did not create this account, you can ignore this email.</p>`,
    });
  } catch (cause) {
    const error = new Error('Unable to send the verification email. Please try again.');
    error.status = 502;
    error.cause = cause;
    throw error;
  }
}
