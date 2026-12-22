import { Link } from 'react-router';
import { buttonClass } from '../components/ui';

export default function Accueil() {
  return (
    <section className="space-y-5">
      <h1 className="text-2xl font-bold sm:text-4xl">Gérez vos livraisons simplement</h1>
      <p className="max-w-xl text-slate-600">
        Commandes, livreurs et suivi en temps réel, dans un espace réservé à votre entreprise.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link to="/inscription" className={buttonClass}>Essayer gratuitement 14 jours</Link>
        <Link to="/connexion" className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-center font-medium">
          Se connecter
        </Link>
      </div>
      <p>
        Vous attendez un colis ? <Link to="/suivi" className="text-indigo-700 underline">Suivre ma livraison</Link>
      </p>
    </section>
  );
}
