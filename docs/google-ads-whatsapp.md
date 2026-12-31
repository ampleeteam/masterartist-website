# Google Ads → WhatsApp

Paid Ads visitors who click a WhatsApp button are tagged with a `G-XXXXXX` code. The studio sees that code in the chat, and the CRM receives the click ids.

## Final URL suffix

The **Final URL suffix** is set in Google Ads (account or campaign). Leave **auto-tagging on**.

Current live suffix (read-only check, 23 Dec 2026): every Search campaign still uses the older suffix below. Nothing has been changed in Google Ads.

```
utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_content={creative}&utm_term={keyword}&ma_adgroup={adgroupid}&ma_device={device}&ma_network={network}
```

### New suffix (settled 23 Dec 2026, not applied)

Settled naming: `utm_campaign` uses the plan names, the Google campaign number moves to `utm_id={campaignid}`, `utm_content` carries the audience code on every link, and the creative number moves to a new `ma_creative={creative}` field. `utm_term={keyword}`, `ma_adgroup`, `ma_device` and `ma_network` stay as they are.

| Campaign (plan name) | Audience code | Final URL suffix |
| :-- | :-- | :-- |
| team-building | TB | `utm_source=google&utm_medium=cpc&utm_campaign=team-building&utm_id={campaignid}&utm_content=TB&ma_creative={creative}&utm_term={keyword}&ma_adgroup={adgroupid}&ma_device={device}&ma_network={network}` |
| birthdays | BD | `utm_source=google&utm_medium=cpc&utm_campaign=birthdays&utm_id={campaignid}&utm_content=BD&ma_creative={creative}&utm_term={keyword}&ma_adgroup={adgroupid}&ma_device={device}&ma_network={network}` |
| workshops | WK | `utm_source=google&utm_medium=cpc&utm_campaign=workshops&utm_id={campaignid}&utm_content=WK&ma_creative={creative}&utm_term={keyword}&ma_adgroup={adgroupid}&ma_device={device}&ma_network={network}` |
| baking (JP-G3) | WK | `utm_source=google&utm_medium=cpc&utm_campaign=workshops&utm_id={campaignid}&utm_content=WK&ma_creative={creative}&utm_term={keyword}&ma_adgroup={adgroupid}&ma_device={device}&ma_network={network}` |
| mums | MM | `utm_source=google&utm_medium=cpc&utm_campaign=mums&utm_id={campaignid}&utm_content=MM&ma_creative={creative}&utm_term={keyword}&ma_adgroup={adgroupid}&ma_device={device}&ma_network={network}` |
| kids | KC | `utm_source=google&utm_medium=cpc&utm_campaign=kids&utm_id={campaignid}&utm_content=KC&ma_creative={creative}&utm_term={keyword}&ma_adgroup={adgroupid}&ma_device={device}&ma_network={network}` |
| evening | EV | `utm_source=google&utm_medium=cpc&utm_campaign=evening&utm_id={campaignid}&utm_content=EV&ma_creative={creative}&utm_term={keyword}&ma_adgroup={adgroupid}&ma_device={device}&ma_network={network}` |
| brand (existing "MA Search – Brand", no audience code settled) | none | `utm_source=google&utm_medium=cpc&utm_campaign=brand&utm_id={campaignid}&ma_creative={creative}&utm_term={keyword}&ma_adgroup={adgroupid}&ma_device={device}&ma_network={network}` |

Notes:
- Today the account has five campaigns: "MA Search – Workshops KL" and "MA Search – Brand" (enabled), "MA Search - Local Classes" and "MA Search – Maps Near Me" (paused), and "Master Artist Google Ad" (removed). There is no baking campaign. The six plan campaigns do not exist yet, so their suffixes are for when they are created. Which plan name the existing Workshops KL, Local Classes and Maps Near Me campaigns should use is a manager decision.
- Baking (JP-G3) is the January plan's Baking campaign. It uses the workshops line unchanged, with audience code WK (Claude Duet, CD-20261223-18).
- Brand is not one of the six plan names and has no audience code, so `utm_campaign=brand` is only a proposal and `utm_content` is left out. Brand visitors still get an audience from the page they land on.
- Changing a live campaign's suffix needs a manager's approval. Accepted is not approval.

Auto-tagging adds `gclid` (and `gbraid` or `wbraid` on app clicks). Do not put `gclid` in the suffix. A hand-written `gclid` would replace the one Google generates.

`utm_source=google` and `utm_medium=cpc` match the labels the site already understands (`google` counts as a Google visit; `cpc`, `paid`, and `ppc` count as paid). `utm_campaign`, `utm_content`, and `utm_term` were already stored. `utm_id` was optional before; with the new suffix it carries `{campaignid}`. The site's Google ref code (`attribution.mjs`, used by `assets/ma.js`) already reads `utm_id` from the landing URL and posts it to the CRM `ad-ref` function, which stores it in `ad_click_refs.utm_id`. `ma_adgroup`, `ma_device`, and `ma_network` are ValueTrack fields (`{adgroupid}`, `{device}`, `{network}`) so the CRM can see the ad group, device, and network.

`ma_creative` is **not yet captured or stored**. The site does not read `ma_creative`, and the CRM `ad-ref` function rejects any key it does not know (`unknown field`), so the site must not post it yet. Until a small CRM staging change accepts and stores `ma_creative` (and the site then sends it), the creative number is not kept once it leaves `utm_content`. Nothing in the suffix is a person's name, email, or phone.

## What happens on the site

The landing URL is stored in the browser for 30 days (first visit and most recent visit). No cookies and no personal details.

When that visitor clicks any WhatsApp button (`wa.me` or `api.whatsapp.com`, including workshop booking and trial forms), the chat opens on **60102779426** with the existing prefilled message plus a last line:

```
(ref G-XXXXXX)
```

The same code is reused for 30 days for that browser. The click is not delayed if the CRM request fails.

A separate note is sent to `https://fudaosneozobacdalncv.supabase.co/functions/v1/ad-ref` with the ref, `gclid`, `gbraid`, `wbraid`, the UTM and `ma_*` fields, the landing path, the referrer host, when we first saw the browser, and when they clicked.

Visitors from Meta or TikTok are unchanged: no `G-` code is added, and any `Ref: FB` line the older pages already add stays as it is.
