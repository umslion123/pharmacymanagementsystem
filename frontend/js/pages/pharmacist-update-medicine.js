import { mountShell } from '../layout.js';
import { mountMedicineList } from './medicine-list.js';

const main = mountShell({ role: 'PHARMACIST', active: 'update', title: 'Update medicine' });
if (main) mountMedicineList(main, { mode: 'update' });
