import type { Metadata } from "next";
import { UnitTypeHub } from "@/components/UnitTypeHub";

export const metadata: Metadata = {
  title: "Minor Injuries Unit Waiting Times — Live MIU Waits Near You",
  description:
    "Live waiting times at NHS minor injuries units (MIUs), updated every 30 minutes. Find an MIU near you with the shortest wait, its opening hours, and what an MIU can treat.",
  alternates: { canonical: "/minor-injury-units/" },
};

export default function MinorInjuryUnitsPage() {
  return (
    <UnitTypeHub
      type="MIU"
      heading="Minor injuries unit waiting times"
      intro="Live waits at NHS minor injuries units (MIUs), taken from each trust's own published feed. MIUs treat injuries that are not serious enough for A&E, often in a local community hospital closer to home."
      whenToUse={[
        {
          title: "An MIU can usually help with",
          items: [
            "Sprains, strains and suspected simple fractures",
            "Cuts and wounds that may need stitches or glue",
            "Minor burns and scalds",
            "Bites, stings and splinters",
            "Minor eye injuries such as a scratch or something in the eye",
          ],
        },
        {
          title: "Go to A&E or call 999 instead for",
          items: [
            "Chest pain, breathing difficulty or signs of a stroke",
            "Severe bleeding or a serious head injury",
            "Loss of consciousness or a seizure",
            "Serious illness rather than an injury",
            "Anything you think is life-threatening",
          ],
        },
      ]}
      faqs={[
        {
          q: "What is a minor injuries unit?",
          a: "A minor injuries unit (MIU) is a walk-in NHS service, usually nurse-led, for injuries that need treatment but are not life-threatening. Many are in community hospitals and have shorter opening hours than A&E.",
        },
        {
          q: "Can an MIU treat illnesses?",
          a: "MIUs focus on injuries. For a sudden illness that needs same-day care, an urgent treatment centre or NHS 111 is usually the better option.",
        },
        {
          q: "Are minor injuries units open 24 hours?",
          a: "Most are not. Opening hours vary by unit and some close early or at weekends, so check the unit's page before you travel. Outside those hours, use NHS 111 or an urgent treatment centre.",
        },
        {
          q: "How are these MIU waiting times measured?",
          a: "Each wait comes from the trust's own live feed and is refreshed every 30 minutes. Units without a live feed are listed so you can still find them, marked \"No live feed\".",
        },
      ]}
    />
  );
}
