# Book & pay online tap tracking (CD-20261231-02)

One delegated capture-phase click listener in `assets/ma.js` matches only `a[data-book-online]`. It sends `book_online_click` to GA4 through gtag with `transport_type: 'beacon'`, so the event can survive navigation to the booking page. The same event goes to dataLayer and to Meta Pixel as a custom event with the same data parameters. `transport_type` is only a gtag option.

| Parameter | Value |
| --- | --- |
| `format` | The link's `data-format` |
| `booking_session` | The link's `data-book-session` (workshop session) |
| `booking_path` | The current page path only, without query string or fragment |
| `source` | The visit's traffic source, as added to other tracking events |

`booking_session` and `booking_path` replace `session_id` and `page_path`, which GA4 did not retain as custom parameters for this event. The event contains no personal data. The listener does not prevent or delay navigation and does not track WhatsApp links. This is not a Meta standard conversion or a Google Ads conversion.

Until this fix is deployed, published pages send the previous parameters from PR #201.

GA4 can still batch a beacon event. After the click has bubbled to `window`, a second listener dispatches a synthetic `pagehide` event to flush queued GA4 events, but only for a plain left-click that will navigate in the same tab. It does nothing if the click was cancelled, used Ctrl, Cmd, Shift or Alt, used another button, has a `download` attribute, or targets another browsing context (including through `<base target>`). Every tracked click still sends the beacon event with the same parameters. Navigation continues normally.

If navigation fails after a plain click, GA4 and Ryze timing still end early. This is an accepted edge case.
