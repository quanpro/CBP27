// The address of the Hub's backend: the Firebase function "api" (repo cbp27-backend). Not a secret: it is useless without a
// valid PIN. Leave empty to run the Hub in demo mode with invented questions.
// The way back to Apps Script: put this address in GAS_URL again (every page's CSP still allows it). If people have already
// used the new backend, first copy their results into the Sheet: "The way back" in cbp27-backend/DEPLOY.md.
//   https://script.google.com/macros/s/AKfycbwmRjYXEIT7tWVVIlQPmrFqFB3fjIGjTdh0NB30ZRK5dfFKsjsUTOi3210-BsJ4bEO2/exec
export const GAS_URL = "https://asia-southeast1-cbp27-hub.cloudfunctions.net/api";

// The owner's page, admin.html (cbp27-backend/docs/admin_page.md): its function, and the client id with which Google signs the
// owner in. Neither is a secret: the function lets in only the Google accounts in its own settings. Empty: the page is off.
export const ADMIN_URL = "https://asia-southeast1-cbp27-hub.cloudfunctions.net/admin";
export const ADMIN_CLIENT_ID = "355350884145-vcf9ghk5gklff9dclm6763ve2spqnc07.apps.googleusercontent.com";
