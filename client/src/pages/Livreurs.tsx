import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { authRequest } from '../api';
import { Avatar, buttonClass, ErrorMessage, Field, secondaryButtonClass } from '../components/ui';
import { t } from '../i18n';

interface Driver {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  vehicleType: string | null;
  vehiclePlate: string | null;
  zone: string | null;
  isActive: boolean;
}
interface DriverList { drivers: Driver[]; subscribed: boolean; maxDrivers: number | null }

/** `driver` absent : création. Le mot de passe laissé vide reste inchangé. */
function Formulaire({ driver, onClose }: { driver?: Driver; onClose: () => void }) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (values: Record<string, FormDataEntryValue>) =>
      driver
        ? authRequest(`/drivers/${driver.id}`, values, 'PATCH')
        : authRequest('/drivers', values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['drivers'] });
      onClose();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (driver && !values.password) delete values.password;
    save.mutate(values);
  }

  return (
    <form onSubmit={submit} className="space-y-4 card">
      <h2 className="text-lg font-semibold">{driver ? `Modifier ${driver.fullName}` : t('Nouveau livreur')}</h2>
      <ErrorMessage>{save.error?.message}</ErrorMessage>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Nom complet')} name="fullName" defaultValue={driver?.fullName} required />
        <Field label={t('Adresse e-mail')} name="email" type="email" defaultValue={driver?.email} autoComplete="off" required />
        <Field label={t('Téléphone')} name="phone" type="tel" defaultValue={driver?.phone ?? ''} />
        <Field label={t('Zone')} name="zone" defaultValue={driver?.zone ?? ''} />
        <Field label={t('Type de véhicule')} name="vehicleType" defaultValue={driver?.vehicleType ?? ''} />
        <Field label={t('Immatriculation')} name="vehiclePlate" defaultValue={driver?.vehiclePlate ?? ''} />
        <Field label={driver ? t('Nouveau mot de passe (facultatif)') : t('Mot de passe (10 caractères minimum)')}
          name="password" type="password" autoComplete="new-password" minLength={10} required={!driver} />
      </div>
      <div className="flex flex-wrap gap-3">
        <button className={buttonClass} disabled={save.isPending}>{t('Enregistrer')}</button>
        <button type="button" className={secondaryButtonClass} onClick={onClose}>{t('Annuler')}</button>
      </div>
    </form>
  );
}

export default function Livreurs() {
  const queryClient = useQueryClient();
  // null : formulaire fermé ; 'nouveau' : création ; sinon le livreur modifié.
  const [editing, setEditing] = useState<Driver | 'nouveau' | null>(null);
  const { data, error, isPending } = useQuery({
    queryKey: ['drivers'],
    queryFn: () => authRequest<DriverList>('/drivers'),
  });
  const toggle = useMutation({
    mutationFn: (driver: Driver) =>
      authRequest(`/drivers/${driver.id}`, { isActive: !driver.isActive }, 'PATCH'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['drivers'] }),
  });

  if (isPending) return <p>{t('Chargement…')}</p>;
  if (error) return <ErrorMessage>{error.message}</ErrorMessage>;

  const active = data.drivers.filter((d) => d.isActive).length;
  const full = !data.subscribed || (data.maxDrivers !== null && active >= data.maxDrivers);

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{t('Livreurs')}</h1>
          <p className="text-sm text-slate-600">
            {!data.subscribed
              ? t('Aucun abonnement en cours.')
              : data.maxDrivers === null ? t('Actifs : {n}', { n: active }) : t('Actifs : {n} sur {max}', { n: active, max: data.maxDrivers })}
          </p>
        </div>
        <button className={buttonClass} disabled={full} onClick={() => setEditing('nouveau')}>{t('Ajouter un livreur')}</button>
      </div>

      {editing && (
        <Formulaire key={editing === 'nouveau' ? editing : editing.id}
          driver={editing === 'nouveau' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
      <ErrorMessage>{toggle.error?.message}</ErrorMessage>

      {data.drivers.length === 0 ? (
        <p className="text-slate-600">{t('Aucun livreur pour le moment.')}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.drivers.map((driver) => (
            <li key={driver.id} className="space-y-2 card">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={driver.fullName} />
                  <h2 className="font-bold break-words">{driver.fullName}</h2>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${driver.isActive ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-700'}`}>
                  {driver.isActive ? t('Actif') : t('Désactivé')}
                </span>
              </div>
              <p className="text-sm break-words text-slate-600">
                {[driver.email, driver.phone].filter(Boolean).join(' · ')}
              </p>
              <p className="text-sm text-slate-600">
                {[driver.zone, driver.vehicleType, driver.vehiclePlate].filter(Boolean).join(' · ')}
              </p>
              <div className="flex gap-3 pt-1">
                <button className={secondaryButtonClass} onClick={() => setEditing(driver)}>{t('Modifier')}</button>
                <button className={secondaryButtonClass} disabled={toggle.isPending || (!driver.isActive && full)}
                  onClick={() => toggle.mutate(driver)}>
                  {driver.isActive ? t('Désactiver') : t('Réactiver')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
