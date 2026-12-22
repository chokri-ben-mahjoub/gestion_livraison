import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import writeExcelFile from 'write-excel-file/browser';
import { ar } from '../ar';
import { authRequest } from '../api';
import { buttonClass, ErrorMessage, Field, secondaryButtonClass } from './ui';
import { t } from '../i18n';

const MAX_ROWS = 500;

// [champ envoyé, titre de colonne, obligatoire]
const columns: [string, string, boolean][] = [
  ['recipientName', 'Destinataire', true],
  ['recipientPhone', 'Téléphone', true],
  ['deliveryAddress', 'Adresse de livraison', true],
  ['deliveryCity', 'Ville', true],
  ['pickupAddress', 'Adresse de retrait', false],
  ['amountToCollect', 'Montant à encaisser', false],
  ['deliveryFee', 'Frais de livraison', false],
  ['packageDetails', 'Contenu', false],
  ['scheduledDate', 'Date prévue', false],
  ['notes', 'Notes', false],
];

type Row = Record<string, string | number>;

/** « Téléphone » et « telephone » désignent la même colonne. */
const plain = (title: unknown) => String(title ?? '').normalize('NFD').replace(/[^\p{L}]/gu, '').toLowerCase();

function toValue(field: string, cell: unknown): string {
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  const text = String(cell ?? '').trim();
  if (field === 'amountToCollect' || field === 'deliveryFee') return text.replace(/\s/g, '').replace(',', '.');
  // « 24/12/2026 » saisi comme du texte.
  const french = field === 'scheduledDate' && /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  return french ? `${french[3]}-${french[2].padStart(2, '0')}-${french[1].padStart(2, '0')}` : text;
}

async function readRows(file: File) {
  // Sans « worker » : la politique de sécurité du site interdit ceux que crée la bibliothèque.
  const [titles = [], ...lines] = await readSheet(file, { worker: false }).catch(() => {
    throw new Error(t('Fichier illisible : utilisez un classeur Excel (.xlsx).'));
  });
  const positions = columns.map(([, title]) => titles.findIndex((cell) => [title, ar[title]].some((name) => name && plain(cell) === plain(name))));
  const missing = columns.filter(([, , required], i) => required && positions[i] < 0).map(([, title]) => title);
  if (missing.length) throw new Error(t('Colonnes manquantes : {liste}.', { liste: missing.map((m) => t(m)).join(', ') }));

  let numericPhone = false;
  const rows: Row[] = [];
  lines.forEach((cells, index) => {
    if (cells.every((cell) => cell === null || String(cell).trim() === '')) return;
    const row: Row = { line: index + 2 };
    columns.forEach(([field], i) => {
      if (positions[i] >= 0) row[field] = toValue(field, cells[positions[i]]);
    });
    if (typeof cells[positions[1]] === 'number') numericPhone = true;
    rows.push(row);
  });
  if (!rows.length) throw new Error(t('Le fichier ne contient aucune commande.'));
  if (rows.length > MAX_ROWS) throw new Error(t('{n} commandes au maximum par fichier.', { n: MAX_ROWS }));
  return { rows, numericPhone };
}

const downloadTemplate = () => writeExcelFile(
  [columns.map(([, title]) => ({ value: t(title), fontWeight: 'bold' as const }))],
  { columns: columns.map(() => ({ width: 24 })), sheet: t('Commandes') },
).toFile('modele-commandes.xlsx');

export default function ImportCommandes({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [pickup, setPickup] = useState('');
  const read = useMutation({ mutationFn: readRows });
  const send = useMutation({
    mutationFn: () => authRequest<{ created: number }>('/orders/import', {
      rows: read.data!.rows.map((row) => ({ ...row, pickupAddress: row.pickupAddress || pickup })),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['orders'] }),
  });
  const rows = read.data?.rows;
  const needsPickup = rows?.some((row) => !row.pickupAddress);

  if (send.data) {
    return (
      <div className="card space-y-3">
        <p role="status" className="font-semibold text-green-700">{t('{n} commande(s) créée(s).', { n: send.data.created })}</p>
        <button className={buttonClass} onClick={onClose}>{t('Fermer')}</button>
      </div>
    );
  }

  return (
    <form className="card space-y-4" onSubmit={(event) => { event.preventDefault(); send.mutate(); }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">{t('Importer depuis Excel')}</h2>
        <button type="button" className="link text-sm" onClick={() => void downloadTemplate()}>{t('Télécharger le modèle')}</button>
      </div>
      <p className="text-sm text-slate-600">{t('Une commande par ligne,')}{' '}{MAX_ROWS}{' '}{t('au maximum. Mettez la colonne Téléphone au format « Texte » pour garder le 0 initial.')}</p>
      <label className="block text-sm font-semibold">{t('Fichier Excel (.xlsx)')}<input type="file" accept=".xlsx" className="mt-1 block w-full text-sm font-normal"
          onChange={(event) => {
            const file = event.target.files?.[0];
            send.reset();
            if (file) read.mutate(file); else read.reset();
          }} />
      </label>
      <ErrorMessage>{read.error?.message ?? send.error?.message}</ErrorMessage>
      {rows && (
        <>
          {read.data!.numericPhone && (
            <p className="text-sm text-amber-700">{t('Des téléphones sont saisis comme des nombres : vérifiez qu’il ne manque pas de 0.')}</p>
          )}
          <div className="max-h-64 overflow-auto rounded-xl border border-slate-200">
            <table className="w-full text-start text-sm">
              <thead className="sticky top-0 bg-slate-50">
                <tr>{[t('Ligne'), t('Destinataire'), t('Téléphone'), t('Ville'), t('Montant')].map((t) => <th key={t} className="px-3 py-2">{t}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.line}>
                    {['line', 'recipientName', 'recipientPhone', 'deliveryCity', 'amountToCollect'].map((field) => (
                      <td key={field} className="px-3 py-1.5">{row[field]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {needsPickup && (
            <Field label={t('Adresse de retrait (pour les lignes qui n’en ont pas)')} value={pickup} required maxLength={300}
              onChange={(e) => setPickup(e.target.value)} />
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button className={buttonClass} disabled={!rows || send.isPending}>
          {rows ? t('Créer {n} commande(s)', { n: rows.length }) : t('Créer les commandes')}
        </button>
        <button type="button" className={secondaryButtonClass} onClick={onClose}>{t('Annuler')}</button>
      </div>
    </form>
  );
}
