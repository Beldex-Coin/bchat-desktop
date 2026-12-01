import _ from 'lodash';

// stands in for the caller's name in the translated text, swapped for the name label afterwards
// (a private-use character, so it can't clash with real text)
const NAME_MARK = '\uE000';

// A quoted phrase. Neither mark may touch a Latin letter on its outer side, so the apostrophe in
// "l'autorizzazione" or "Ayarları'nda" is not taken for a quote; CJK text (no spaces) still matches.
const QUOTED = /()(?<![A-Za-z\u00C0-\u024F])(['"‘“„«「])([^'"‘’“”„«»「」]+)(['"’”»」])(?![A-Za-z\u00C0-\u024F])/g;

export function missedCallPermissionHtml(displayName: string): string {
  const raw = window.i18n('callMissedCausePermission', [NAME_MARK]);
  const name = `<span class="missed-call__name">${_.escape(displayName)}</span>`;
  const em = (text: string) => `<span class="missed-call__em">${_.escape(text)}</span>`;
  // the settings name in the user's language (the same text the Call Permission popup picks out)
  const settings = window.i18n('callPermissionPrivacySettings');
  const settingsRe = settings ? new RegExp(_.escapeRegExp(_.escape(settings)), 'iu') : null;
  let settingsDone = false;
  const plain = (text: string) => {
    let out = _.escape(text).replace(NAME_MARK, name);
    if (settingsRe && !settingsDone && settingsRe.test(out)) {
      settingsDone = true;
      out = out.replace(settingsRe, m => `<span class="missed-call__em">${m}</span>`);
    }
    return out;
  };

  let html = '';
  let last = 0;
  raw.replace(QUOTED, (match, lead: string, open: string, inner: string, close: string, at: number) => {
    html += plain(raw.slice(last, at) + lead);
    html += _.escape(open);
    html += inner === NAME_MARK ? name : em(inner);
    html += _.escape(close);
    last = at + match.length;
    return match;
  });
  html += plain(raw.slice(last));
  return html;
}
