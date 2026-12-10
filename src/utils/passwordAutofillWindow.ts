import {LOCK_AUTHORIZED_TIME} from '../constants/Lock';

let windowOpenUntil = 0;

export const openPasswordAutofillWindow = () => {
  windowOpenUntil = Date.now() + LOCK_AUTHORIZED_TIME * 1000;
};

export const isPasswordAutofillWindowOpen = () => Date.now() < windowOpenUntil;
