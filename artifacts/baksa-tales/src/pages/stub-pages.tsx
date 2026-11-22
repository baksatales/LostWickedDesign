import { Link } from 'wouter';
import { Seo } from './storefront-shared';

function ComingSoon({ title, eyebrow, intro }: { title: string; eyebrow: string; intro: string }) {
  return (
    <main className="bk-formpage">
      <Seo title={`Baksa Tales | ${title}`} description={intro} />
      <span className="bk-eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p>{intro}</p>
      <Link className="bk-btn" href="/home">Back to home</Link>
    </main>
  );
}

export function HomePage() {
  return <ComingSoon title="Home" eyebrow="Handmade gifts from independent Indian makers" intro="Discover beautiful objects made by independent Indian makers." />;
}

export function GiftingStudioPage() {
  return <ComingSoon title="Gifting Studio" eyebrow="Thoughtful gifting" intro="Curated gift sets, keepsake boxes and bespoke gifting for every occasion." />;
}

export function TheGiftingEditPage() {
  return <ComingSoon title="The Gifting Edit" eyebrow="For teams and bulk" intro="Thoughtful gifts for employees, clients, guests and weddings. Tell us what you are planning." />;
}

export function JournalPage() {
  return <ComingSoon title="The Journal" eyebrow="Stories from the makers" intro="Maker stories, craft discoveries and ideas worth sharing." />;
}

export function JournalStoryPage({ slug }: { slug: string }) {
  return <ComingSoon title="The Journal" eyebrow={slug.replaceAll('-', ' ')} intro="A story from the Baksa Tales journal." />;
}

export function DilSeDuniyaTakPage() {
  return <ComingSoon title="Dil Se Duniya Tak" eyebrow="Our initiative" intro="Taking the work of independent Indian makers to the world." />;
}

export function KalaSamagamPage() {
  return <ComingSoon title="Kala Samāgam" eyebrow="A gathering of craft" intro="A celebration of independent Indian makers and their craft. Dates coming soon." />;
}

export function BuzzLabPage() {
  return <ComingSoon title="The Buzz Lab" eyebrow="Learn from the makers" intro="Practical learning for craft and small creative businesses." />;
}

export function BuzzLabClassPage({ slug }: { slug: string }) {
  return <ComingSoon title="The Buzz Lab" eyebrow={slug.replaceAll('-', ' ')} intro="A class from The Buzz Lab." />;
}

export function AboutPage() {
  return <ComingSoon title="About Us" eyebrow="Who we are" intro="The people, the ideas and the beautiful chaos behind Baksa Tales." />;
}

export function FaqsPage() {
  return <ComingSoon title="FAQs" eyebrow="Need help?" intro="Answers to the most common questions about shopping with Baksa Tales." />;
}

export function ContactPage() {
  return <ComingSoon title="Contact Us" eyebrow="Say hello" intro="We are here to help. Reach us at hello@baksatales.com." />;
}

export function TrackOrderPage() {
  return <ComingSoon title="Track Your Order" eyebrow="Where is my order?" intro="Enter your order number to see the latest on your delivery." />;
}

export function ShippingPage() {
  return <ComingSoon title="Shipping" eyebrow="Delivery information" intro="Everything you need to know about how we get your order to you." />;
}

export function ReturnsPage() {
  return <ComingSoon title="Returns and Refunds" eyebrow="Something not right?" intro="Our returns and refund policy for purchases made on Baksa Tales." />;
}

export function TermsPage() {
  return <ComingSoon title="Terms and Conditions" eyebrow="The fine print" intro="Terms and conditions for using Baksa Tales." />;
}

export function PrivacyPage() {
  return <ComingSoon title="Privacy Policy" eyebrow="Your data" intro="How Baksa Tales collects, uses and protects your personal information." />;
}

export function CookiesPage() {
  return <ComingSoon title="Cookie Policy" eyebrow="Cookies" intro="How Baksa Tales uses cookies on this website." />;
}

export function DisclaimerPage() {
  return <ComingSoon title="Disclaimer" eyebrow="Legal" intro="Disclaimer for content and services provided by Baksa Tales." />;
}

const MOOD_META: Record<string, { title: string; eyebrow: string; intro: string }> = {
  'the-explorer':          { title: 'The Explorer',          eyebrow: 'Shop by mood',  intro: 'For the curious soul who is always seeking something new and unexpected.' },
  'the-heart-giver':       { title: 'The Heart-Giver',       eyebrow: 'Shop by mood',  intro: 'For the person whose love language is a beautifully chosen gift.' },
  'the-showstopper':       { title: 'The Showstopper',       eyebrow: 'Shop by mood',  intro: 'For the one who deserves something truly remarkable.' },
  'the-soul-soother':      { title: 'The Soul Soother',      eyebrow: 'Shop by mood',  intro: 'For the person who needs a quiet moment and something gentle.' },
  'the-thoughtful-planner':{ title: 'The Thoughtful Planner',eyebrow: 'Shop by mood',  intro: 'For the organised mind who appreciates gifts with meaning and purpose.' },
};

export function MoodPage({ mood }: { mood: string }) {
  const meta = MOOD_META[mood] ?? { title: mood.replaceAll('-', ' '), eyebrow: 'Shop by mood', intro: 'Gifts chosen by mood.' };
  return (
    <main className="bk-formpage">
      <Seo title={`Baksa Tales | ${meta.title}`} description={meta.intro} />
      <span className="bk-eyebrow">{meta.eyebrow}</span>
      <h1>{meta.title}</h1>
      <p>{meta.intro}</p>
      <Link className="bk-btn" href="/shop">Shop the edit</Link>
    </main>
  );
}
