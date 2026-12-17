// Hindi. Same keys as en.ts; the compiler enforces it.
import type { Strings } from "./en";

export const hi: Strings = {
  appName: "Raasta",
  back: "वापस",
  disclaimer: "Raasta भारतीय एयरलाइन नियमों की जाँच करता है। यह कानूनी सलाह नहीं है।",
  langToggle: "English",
  langToggleLabel: "Switch to English",
  start: {
    title: "उड़ान रद्द या लेट हुई? एयरलाइन का संदेश यहाँ चिपकाएँ।",
    messageLabel: "एयरलाइन का संदेश",
    messagePlaceholder: "SMS या ईमेल यहाँ चिपकाएँ",
    check: "देखें मुझे क्या मिलना चाहिए",
    reading: "आपका संदेश पढ़ा जा रहा है...",
    notFlight: "यह एयरलाइन का संदेश नहीं लगता। अपनी उड़ान का SMS या ईमेल चिपकाएँ।",
    promiseTitle: "आपकी उड़ान रद्द हुई। यह रहा आपका हक़।",
    promiseBody:
      "एयरलाइन का संदेश चिपकाएँ। Raasta उसे भारत के DGCA नियमों से मिलाता है, काउंटर पर दिखाने के लिए कार्ड देता है, और आपके कहने पर आपका क्लेम आपके अपने ईमेल ऐप में खोल देता है।",
    points: [
      { title: "नियम तय करते हैं, AI नहीं", body: "हर रकम जाँचे हुए कोड से आती है।" },
      { title: "आपके बिना कुछ नहीं भेजा जाता", body: "हर क्लेम आप पहले पढ़ते हैं।" },
      { title: "हर नियम उद्धृत", body: "DGCA के शब्दों में, ज्यों का त्यों।" },
    ],
  },
};
