// Shown after "Exit". A browser only lets a script close a tab that the script opened,
// so we try, and otherwise leave the message on screen.
import { pageUrl } from '../config.js';
import { START_PAGE, clearSession } from '../session.js';

clearSession();
document.getElementById('login-link').href = pageUrl(START_PAGE);
window.close();
