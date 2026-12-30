import { mountShell } from '../layout.js';
import { mountAccountPage } from './account.js';

const main = mountShell({ role: 'ADMIN', active: 'account', title: 'My account' });
if (main) mountAccountPage(main);
