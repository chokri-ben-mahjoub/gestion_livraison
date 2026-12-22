import { Link } from 'react-router';
import Icon, { type IconName } from '../components/Icon';
import { buttonClass, secondaryButtonClass } from '../components/ui';
import { t } from '../i18n';

const features: [IconName, string, string][] = [
  ['box', t('Commandes'), t('Créez, affectez et suivez chaque colis, du retrait à la livraison.')],
  ['truck', t('Espace livreur'), t('Sur téléphone : courses du jour, appel, itinéraire et statut en un geste.')],
  ['qr', t('Bons et étiquettes'), t('Imprimez avec un QR code qui ouvre le suivi du colis.')],
  ['route', t('Suivi client'), t('Vos clients suivent leur colis sans créer de compte.')],
  ['cash', t('Encaissements'), t('Montants à la livraison et résultats par livreur.')],
  ['shield', t('Données séparées'), t('Chaque entreprise ne voit que ses propres données.')],
];

export default function Accueil() {
  return (
    <div className="space-y-14">
      <section className="mx-auto max-w-3xl space-y-6 pt-6 text-center sm:pt-14">
        <p className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-800">
          <Icon name="check" className="size-4" />{' '}{t('14 jours d’essai gratuit')}</p>
        <h1 className="text-4xl font-extrabold tracking-tight text-balance sm:text-6xl">{t('Vos livraisons,')}{' '}
          <span className="bg-linear-to-r from-brand-600 to-sky-500 bg-clip-text text-transparent">{t('suivies en direct')}</span>
        </h1>
        <p className="mx-auto max-w-xl text-lg text-slate-600">{t('Commandes, livreurs et suivi client, dans un espace réservé à votre entreprise.')}</p>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <Link to="/inscription" className={buttonClass}>{t('Essayer gratuitement')}</Link>
          <Link to="/suivi" className={`${secondaryButtonClass} py-2.5 text-base`}>
            <Icon name="search" />{' '}{t('Suivre ma livraison')}</Link>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {features.map(([icon, title, text]) => (
          <article key={title} className="card card-hover">
            <span className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon name={icon} /></span>
            <h2 className="mt-4 text-lg font-bold">{title}</h2>
            <p className="mt-1 text-slate-600">{text}</p>
          </article>
        ))}
      </section>
    </div>
  );
}
