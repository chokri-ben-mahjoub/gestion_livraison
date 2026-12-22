import { z } from 'zod';

export const email = z.email('Adresse e-mail invalide.').max(200);
export const newPassword = z.string()
  .min(10, 'Le mot de passe doit contenir au moins 10 caractères.')
  .refine((v) => Buffer.byteLength(v) <= 72, 'Mot de passe trop long.');
export const fullName = z.string().trim().min(2, 'Nom trop court.').max(100);
/** Champ facultatif : une chaîne vide efface la valeur. */
export const optionalText = z.string().trim().max(100).transform((v) => v || null);
