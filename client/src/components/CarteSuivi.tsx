import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { locale, t } from '../i18n';

export interface Position { latitude: number; longitude: number; updatedAt: string }

const icon = L.divIcon({
  className: '',
  html: '<span style="display:block;width:22px;height:22px;border-radius:50%;background:#6334e9;border:4px solid #fff;box-shadow:0 0 0 6px rgba(99,52,233,.3)"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

export default function CarteSuivi({ position }: { position: Position }) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<{ map: L.Map; marker: L.Marker } | null>(null);
  const { latitude, longitude } = position;

  useEffect(() => {
    const created = L.map(element.current!).setView([0, 0], 15);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      // OpenStreetMap exige l'origine du site ; l'adresse complète (numéro de suivi) n'est pas envoyée.
      referrerPolicy: 'strict-origin-when-cross-origin',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(created);
    map.current = { map: created, marker: L.marker([0, 0], { icon, title: t('Livreur'), alt: t('Livreur') }).addTo(created) };
    return () => { created.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    map.current?.marker.setLatLng([latitude, longitude]);
    map.current?.map.setView([latitude, longitude], map.current.map.getZoom(), { animate: false });
  }, [latitude, longitude]);

  return (
    <figure className="space-y-1.5">
      <div ref={element} dir="ltr" className="relative z-0 h-64 overflow-hidden rounded-xl border border-slate-200" />
      <figcaption className="text-xs text-slate-600">{t('Position du livreur à')}{' '}{new Date(position.updatedAt).toLocaleTimeString(locale, { timeStyle: 'short' })}
      </figcaption>
    </figure>
  );
}
