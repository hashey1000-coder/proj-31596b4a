import type { Metadata } from "next";
import { UnitTypeHub } from "@/components/UnitTypeHub";

export const metadata: Metadata = {
  title: "Urgent Treatment Centre Waiting Times — Live UTC Waits UK",
  description:
    "Live waiting times at NHS urgent treatment centres (UTCs) across the UK, updated every 30 minutes. Find the shortest UTC wait near you and when to use a UTC instead of A&E.",
  alternates: { canonical: "/urgent-treatment-centres/" },
};

export default function UrgentTreatmentCentresPage() {
  return (
    <UnitTypeHub
      type="UTC"
      heading="Urgent treatment centre waiting times"
      intro="Live waits at NHS urgent treatment centres (UTCs), taken from each trust's own published feed. UTCs treat urgent but not life-threatening problems, and the wait is often much shorter than at a main A&E."
      whenToUse={[
        {
          title: "A UTC can usually help with",
          items: [
            "Sprains, strains and suspected broken bones",
            "Minor head injuries without loss of consciousness",
            "Cuts, grazes and minor burns or scalds",
            "Minor eye problems and bites or stings",
            "Fevers, rashes and infections that need same-day care",
          ],
        },
        {
          title: "Go to A&E or call 999 instead for",
          items: [
            "Chest pain, breathing difficulty or signs of a stroke",
            "Severe bleeding or a serious head injury",
            "Loss of consciousness, a seizure or sudden confusion",
            "A severe allergic reaction",
            "Anything you think is life-threatening",
          ],
        },
      ]}
      faqs={[
        {
          q: "What is an urgent treatment centre?",
          a: "An urgent treatment centre (UTC) is an NHS service for injuries and illnesses that need same-day care but are not life-threatening. UTCs are led by GPs, nurses or other clinicians and are open at least 12 hours a day; many sit next to a hospital A&E.",
        },
        {
          q: "Do I need an appointment for a UTC?",
          a: "Most UTCs accept walk-ins, but some prefer you to call NHS 111 first so they can book you a time slot. Check the unit's page for its opening hours before you travel.",
        },
        {
          q: "How are these UTC waiting times measured?",
          a: "Each wait comes from the trust's own live feed and is refreshed every 30 minutes. Trusts measure waits differently — some publish the typical time to be seen, others a time band — so treat the figure as a guide to how busy the unit is.",
        },
        {
          q: "Is a UTC quicker than A&E?",
          a: "Usually, for minor problems. A&E has to see the most seriously ill patients first, so people with minor injuries can wait a long time there. Compare the live waits above with nearby A&Es before you set off.",
        },
      ]}
    />
  );
}
