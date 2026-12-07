import type { ReactNode } from 'react';
import {
  BarChart3,
  Briefcase,
  Camera,
  ClipboardList,
  HelpCircle,
  Home,
  MapPin,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { NavIconKey } from '../lib/navigation';

export function renderNavIcon(icon: NavIconKey, size = 18): ReactNode {
  switch (icon) {
    case 'home':
      return <Home size={size} strokeWidth={2.1} aria-hidden="true" />;
    case 'report':
      return <Camera size={size} strokeWidth={2.2} aria-hidden="true" />;
    case 'map':
      return <MapPin size={size} strokeWidth={2.1} aria-hidden="true" />;
    case 'my_reports':
      return <ClipboardList size={size} strokeWidth={2.1} aria-hidden="true" />;
    case 'cases':
      return <Briefcase size={size} strokeWidth={2.1} aria-hidden="true" />;
    case 'my_cases':
      return <ClipboardList size={size} strokeWidth={2.1} aria-hidden="true" />;
    case 'volunteer':
      return <Users size={size} strokeWidth={2.1} aria-hidden="true" />;
    case 'how_it_works':
      return <HelpCircle size={size} strokeWidth={2.1} aria-hidden="true" />;
    case 'admin_verify':
      return <ShieldCheck size={size} strokeWidth={2.1} aria-hidden="true" />;
    case 'admin_stats':
      return <BarChart3 size={size} strokeWidth={2.1} aria-hidden="true" />;
  }
}
