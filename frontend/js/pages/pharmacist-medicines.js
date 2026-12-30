import { mountShell } from '../layout.js';
import { mountMedicineList } from './medicine-list.js';

const main = mountShell({ role: 'PHARMACIST', active: 'medicines', title: 'View medicine' });
if (main) mountMedicineList(main, { mode: 'view' });
