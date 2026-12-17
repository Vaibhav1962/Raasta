// Every user-facing string, English. hi.ts must have exactly the same keys.
export const en = {
  appName: "Raasta",
  back: "Back",
  disclaimer: "Raasta checks Indian airline rules. It isn't legal advice.",
  langToggle: "हिन्दी",
  langToggleLabel: "Switch to Hindi",
  start: {
    title: "Flight cancelled or late? Paste the airline's message.",
    messageLabel: "Airline message",
    messagePlaceholder: "Paste the SMS or email here",
    check: "Check what I'm owed",
    reading: "Reading your message...",
    notFlight: "This doesn't look like an airline message. Paste the SMS or email about your flight.",
    promiseTitle: "Your flight was cancelled. Here's what you're owed.",
    promiseBody:
      "Paste the airline's message. Raasta checks it against India's DGCA rules, gives you a card to show at the counter, and opens your claim in your own email app when you say so.",
    points: [
      { title: "Rules decide, not AI", body: "Every amount comes from tested code." },
      { title: "Nothing sent without you", body: "You read every claim first." },
      { title: "Every rule quoted", body: "Word for word from the DGCA." },
    ],
  },
};

export type Strings = typeof en;
