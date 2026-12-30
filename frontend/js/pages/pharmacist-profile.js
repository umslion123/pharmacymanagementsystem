import { mountShell } from '../layout.js';
import { mountAccountPage } from './account.js';

const main = mountShell({ role: 'PHARMACIST', active: 'profile', title: 'Profile' });
if (main) mountAccountPage(main);
