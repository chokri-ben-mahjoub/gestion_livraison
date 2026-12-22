import nodemailer from 'nodemailer';
import { config } from './config.js';

export interface Mail { to: string; subject: string; text: string }
export type Mailer = (mail: Mail) => Promise<void>;

/** Envoi par SMTP. Sans SMTP_URL, le message est affiché dans le terminal en développement. */
export function createMailer(smtpUrl = config.smtpUrl): Mailer {
  if (smtpUrl) {
    const transport = nodemailer.createTransport(smtpUrl);
    return async (mail) => {
      await transport.sendMail({ from: config.mailFrom, ...mail });
    };
  }
  return async (mail) => {
    // En production, ne jamais écrire un lien de réinitialisation dans les journaux.
    if (config.production) throw new Error('SMTP_URL non configurée : e-mail non envoyé.');
    console.log(`\n--- E-mail (non envoyé) à ${mail.to} : ${mail.subject}\n${mail.text}\n---\n`);
  };
}
