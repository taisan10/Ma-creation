import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import { env } from "../config/env.js";
import User from "../models/AUTH/User.js";
import Service from "../models/CMS/Service.js";
import Plan from "../models/CMS/Plan.js";
import Page from "../models/CMS/Page.js";
import FAQ from "../models/CMS/FAQ.js";
import SiteSettings from "../models/CMS/SiteSettings.js";
import { hashPassword } from "../utils/password.util.js";

const services = [
  [
    "registration",
    "MSME Certification",
    "MSME QuickStart",
    499,
    "₹499 + GST",
    "Fast-tracked registration, basic compliance check",
  ],
  [
    "registration",
    "Startup India Registration",
    "Startup Launchpad",
    799,
    "₹799 + GST",
    "Personalized guidance, basic follow-up support",
  ],
  [
    "registration",
    "GeM Registration",
    "GeM Gateway",
    1000,
    "₹1,000 + GST",
    "Buyer & Seller accounts, portal setup, login verification",
  ],
  [
    "registration",
    "Udyam Registration",
    "Udyam Express",
    599,
    "₹599 + GST",
    "Quick online registration, certificate download support",
  ],
  [
    "registration",
    "GST Registration",
    "GST QuickFile",
    699,
    "₹699 + GST",
    "Online filing & verification, PAN linkage support",
  ],
  [
    "oem",
    "OEM / Vendor Registration",
    "Vendor Launchpad",
    8000,
    "₹8,000 + GST",
    "Complete registration services",
  ],
  [
    "oem",
    "Simple Package",
    "Vendor Express",
    100,
    "₹100 + GST",
    "Quick basic registration support",
  ],
  [
    "oem",
    "L1 Package",
    "Vendor Pro",
    1000,
    "₹1,000 + GST + 1%",
    "Advanced services with L1 support",
  ],
  [
    "oem",
    "Tender Filing",
    "BidMax",
    1500,
    "₹1,500 + GST + charges",
    "End-to-end tender filing assistance",
  ],
  [
    "oem",
    "OEM Inclusion Support",
    "OEM Accelerator",
    5000,
    "₹5,000 + GST",
    "Assistance with OEM verification, vendor authorization, document submission",
  ],
  [
    "oem",
    "Product Verification & Certification",
    "CertiPro",
    2500,
    "₹2,500 + GST",
    "ISO, BIS, and other certifications assistance",
  ],
  [
    "oem",
    "GeM Category Setup",
    "Category Creator",
    3000,
    "₹3,000 + GST",
    "Help with creating/optimizing product/service categories, BOQ setup",
  ],
  [
    "oem",
    "Vendor Assessment Preparation",
    "Assessment Ready",
    4500,
    "₹4,500 + GST",
    "Document checklist, video assessment prep, compliance support",
  ],
  [
    "addon",
    "GeM Invoice Creation",
    "Invoice QuickFill",
    999,
    "₹999 + GST",
    "Auto-generation of invoices for GeM orders",
  ],
  [
    "addon",
    "Bid Objection Handling",
    "Bid Defender",
    1500,
    "₹1,500 + GST",
    "Drafting and submission of objection replies",
  ],
  [
    "addon",
    "Price Analysis for Bids",
    "Price Analyzer",
    2000,
    "₹2,000 + GST",
    "Competitor price analysis, bid optimization suggestions",
  ],
  [
    "addon",
    "Monthly GeM Report",
    "Insight360",
    2500,
    "₹2,500 + GST",
    "Dashboard of account performance, orders, tenders & listings",
  ],
  [
    "addon",
    "Catalog Link Generator",
    "Link Creator",
    1000,
    "₹1,000 + GST",
    "Generate product/service catalog links for sharing & marketing",
  ],
].map((x) => ({
  category: x[0],
  service: x[1],
  planName: x[2],
  price: x[3],
  priceLabel: x[4],
  features: x[5],
}));
const plans = [
  {
    name: "GeM Mastery Program",
    price: 10000,
    billing: "one-time",
    category: "training",
    duration: "2 months",
    features: [
      "Live training",
      "Demo videos",
      "Certification",
      "10–12 free post-training support sessions",
      "Pan-India support",
    ],
  },
  {
    name: "GeM Pro Learner",
    price: 12000,
    billing: "one-time",
    category: "training",
    duration: "2 months",
    features: [
      "Everything in Mastery",
      "Advanced tender filing exercises",
      "Personalized mentorship",
      "Case studies",
    ],
  },
  {
    name: "GeM Certification Bootcamp",
    price: 15000,
    billing: "one-time",
    category: "training",
    duration: "Bootcamp",
    featured: true,
    features: [
      "Everything in Mastery",
      "One-on-one Q&A",
      "GeM portal simulation",
      "Premium resource material",
    ],
  },
  {
    name: "GeM FastTrack",
    price: 18000,
    billing: "one-time",
    category: "training",
    duration: "FastTrack",
    features: [
      "All above",
      "Priority support",
      "Lifetime access to recordings",
      "Dedicated batch group support",
    ],
  },
  {
    name: "GeM Corporate Training",
    price: 25000,
    billing: "per company",
    category: "training",
    duration: "5+ employees",
    features: [
      "Tailored training",
      "Company-specific tender examples",
      "Live corporate mentoring",
    ],
  },
  {
    name: "GeM Essentials",
    price: 5000,
    billing: "one-time",
    category: "service",
    features: [
      "10–15 tender filings",
      "30–40 product listings",
      "Daily maintenance",
      "Basic support",
    ],
  },
  {
    name: "GeM Elite",
    price: 10000,
    billing: "one-time",
    category: "service",
    features: [
      "Unlimited product listings",
      "Daily maintenance",
      "Tender filing",
      "OEM/Vendor assessment for 1 year",
      "10% off OEM inclusion",
    ],
  },
  {
    name: "GeM Premium Plus",
    price: 15000,
    billing: "one-time",
    category: "service",
    featured: true,
    features: [
      "Everything in Elite",
      "Advanced analytics",
      "Price optimization",
      "Priority support",
      "Product catalog management",
    ],
  },
  {
    name: "GeM Business Booster",
    price: 20000,
    billing: "one-time",
    category: "service",
    features: [
      "Everything in Premium Plus",
      "Competitor analysis",
      "Monthly performance report",
      "Bid follow-up support",
    ],
  },
];
const pages = [
  {
    slug: "home",
    title: "Home",
    content: {
      heroEyebrow: "GeM Consultancy · File Ref. MAC/GEM/2025",
      heroTitle: "Every government tender starts with a clean file.",
      heroText:
        "MA Creation registers, lists, trains and bids on your behalf on the Government e‑Marketplace — so your business shows up compliant, verified, and ready for orders.",
      gemTitle: "The portal, in plain terms",
      gemText:
        "Government e‑Marketplace is India’s official platform for online procurement of goods and services by government departments, associations and public sector undertakings. It exists to bring transparency, efficiency and speed to public procurement through reverse e‑auctions, e‑bidding and demand aggregation.",
      stats: [
        { label: "Happy Clients / Partners", value: "500+" },
        { label: "Business Executed on GeM", value: "₹50 Cr+" },
        { label: "Brands Registered", value: "200+" },
        { label: "Products Published", value: "5,000+" },
      ],
      partners: [
        "Apex Industries",
        "Bharat Tools",
        "Nova Healthcare",
        "SunGrid Energy",
        "Urban Furnishings",
        "Prime Packaging",
        "Shree Chemicals",
        "Vertex Digital",
        "NorthStar Services",
        "Civic Works",
      ],
      trainingHighlights: [
        {
          title: "Live batches",
          body: "Practical portal walkthroughs for sellers and teams.",
        },
        {
          title: "Video tutorials",
          body: "Short explainers for listings, bids and dashboard tasks.",
        },
        {
          title: "Case exercises",
          body: "Real-world style scenarios to build decision-making skills.",
        },
        {
          title: "Post-training support",
          body: "Guidance after class so learning turns into action.",
        },
      ],
      testimonials: [
        {
          name: "Client Story 01",
          company: "Manufacturing",
          quote:
            "Registration, catalog setup and bidding support in one workflow.",
          result: "Faster onboarding",
        },
        {
          name: "Client Story 02",
          company: "Healthcare",
          quote:
            "The team helped organise documentation and keep the account moving.",
          result: "Cleaner compliance",
        },
        {
          name: "Client Story 03",
          company: "Services",
          quote:
            "Training plus ongoing support made the portal easier for our team to manage.",
          result: "Better team confidence",
        },
      ],
    },
  },
  {
    slug: "about",
    title: "About Us",
    content: {
      eyebrow: "The firm behind the file",
      title: "A practical GeM partner for sellers, buyers and OEMs.",
      intro:
        "MA Creation combines registration support, catalog operations, bid assistance and training so businesses can work on GeM with clearer processes and better documentation.",
      values: [
        "Compliance-first execution",
        "Hands-on portal support",
        "Transparent communication",
        "Pan-India service coverage",
      ],
      mission:
        "We simplify the operational side of GeM so businesses can spend less time chasing paperwork and more time serving customers.",
      vision:
        "We want every client to have clear processes, measurable performance and access to better digital tools for GeM growth.",
      differentiators: [
        {
          title: "Process visibility",
          body: "See what happens from documents to order closure.",
          icon: "process",
        },
        {
          title: "Compliance first",
          body: "Cleaner documentation and category-aware execution.",
          icon: "shield",
        },
        {
          title: "Data-led advice",
          body: "Use portal and competition signals instead of guesswork.",
          icon: "data",
        },
        {
          title: "Human support",
          body: "Consultants stay available when a portal task gets complicated.",
          icon: "people",
        },
      ],
      method: [
        {
          step: "01",
          title: "Discover",
          body: "Understand your business, products, documents and GeM goals.",
        },
        {
          step: "02",
          title: "Prepare",
          body: "Check documents, categories, specifications and bid readiness.",
        },
        {
          step: "03",
          title: "Execute",
          body: "Register, list, bid, train and monitor according to the chosen scope.",
        },
        {
          step: "04",
          title: "Improve",
          body: "Review performance, fix issues and identify the next growth opportunity.",
        },
      ],
      capabilities: [
        {
          title: "Registration & documentation",
          body: "Seller setup, compliance and document readiness.",
        },
        {
          title: "Catalog & brand management",
          body: "Product upload, corrections and catalogue maintenance.",
        },
        {
          title: "Tender & bid support",
          body: "Eligibility checks, pricing strategy and submission.",
        },
        {
          title: "Training & enablement",
          body: "Live learning, tutorials, exercises and post-training support.",
        },
        {
          title: "Analytics & reporting",
          body: "Performance reviews, competition signals and account insights.",
        },
        {
          title: "OEM & assessment support",
          body: "Vendor assessment, OEM inclusion and category-specific guidance.",
        },
      ],
      outcomes: [
        { value: "500+", label: "Clients & partners" },
        { value: "5,000+", label: "Products published" },
        { value: "24×7", label: "Support availability" },
        { value: "Pan-India", label: "Service coverage" },
      ],
      journeyEyebrow: "The MA Creation GeM Journey",
      journeyTitle: "From clean documents to measurable GeM growth",
      journeyText:
        "We turn the GeM workflow into a clear, trackable journey — preparing the file, building the catalog, supporting bids, following orders and reviewing performance.",
      journey: [
        {
          step: "01",
          title: "Registration & Documents",
          body: "PAN, GST, Udyam and category-specific documents are checked and organised before portal work begins.",
          icon: "file",
        },
        {
          step: "02",
          title: "Catalog & Listing",
          body: "Products, services, brands and specifications are prepared for accurate GeM cataloguing.",
          icon: "list",
        },
        {
          step: "03",
          title: "Tender & Bidding",
          body: "Eligible opportunities are reviewed, bid documents are prepared and submission support is provided.",
          icon: "bid",
        },
        {
          step: "04",
          title: "Orders & Fulfilment",
          body: "Purchase orders, L1 outcomes, invoicing and order-closure tasks stay visible in one workflow.",
          icon: "order",
        },
        {
          step: "05",
          title: "Reporting & Growth",
          body: "Performance, tender activity and account issues are reviewed so the next action is clear.",
          icon: "report",
        },
      ],
      aiTitle: "Smart tools that make GeM work easier",
      aiText:
        "MA Creation can pair human consultancy with practical digital assistance for documents, tenders, questions and structured proposal work.",
      aiTools: [
        {
          title: "AI Chatbot",
          body: "Instant answers to common GeM questions and process guidance.",
          icon: "chat",
        },
        {
          title: "AI Doc Checker",
          body: "Spot common GST, PAN, Udyam and document mismatches before submission.",
          icon: "doc",
        },
        {
          title: "AI Tender Finder",
          body: "Surface relevant tender opportunities based on your category and profile.",
          icon: "tender",
        },
        {
          title: "AI Proposal Writer",
          body: "Draft structured tender responses faster while keeping final review with your team.",
          icon: "bot",
        },
      ],
    },
  },
  {
    slug: "services",
    title: "Services",
    content: {
      eyebrow: "GeM Knowledge Library",
      bookTitle: "The GeM guide your business can actually use.",
      bookIntro:
        "Download the complete Government e-Marketplace step-by-step guide covering registration, product listing, bidding, orders, invoicing, growth strategies and compliance.",
      title:
        "Registration, managed operations, OEM support and bid assistance.",
      intro:
        "From first registration to daily catalog work and tender filing, choose the service layer your business needs.",
    },
  },
  {
    slug: "plans",
    title: "Plans & Pricing",
    content: {
      eyebrow: "Plans & Pricing",
      title: "Choose the level of support your GeM account needs.",
      intro:
        "The plan catalog follows the pricing and feature reference supplied for MA Creation.",
    },
  },
  {
    slug: "policies",
    title: "Policies",
    content: {
      terms: [
        "Acceptance of Terms: Users agree to T&C by using the website or services.",
        "Service Scope: Packages define the services included.",
        "Payment Terms: Applicable fees, GST and payment timelines apply.",
        "User Responsibilities: Users must provide accurate documents and comply with GeM and legal requirements.",
        "Limitation of Liability: MA Creation is not responsible for third-party portal errors, government delays or user mistakes.",
        "Governing Law: Indian law applies; disputes are subject to the stated jurisdiction.",
      ],
      privacy: [
        "Information Collected: Name, email, phone, payment and technical/usage data may be collected.",
        "Use of Data: Service delivery, communication, analytics and marketing with consent.",
        "Sharing: Data may be shared with authorized service providers or when legally required.",
        "Security: Administrative, physical and technical safeguards are used, while internet transmission carries inherent risks.",
        "User Rights: Access, correction, deletion and data export subject to legal obligations.",
      ],
      refund: [
        "Cancellation Window: The supplied reference specifies a 15-day subscription cancellation window.",
        "Refund Timeline: Refunds are processed within 14 working days after a valid request.",
        "Non-refundable scenarios include government portal delays, incomplete/incorrect documents and external dependencies.",
      ],
      training: [
        "Program Duration & Schedule: Live classes and defined course schedules.",
        "Access: Recordings, batch participation and certification where applicable.",
        "Support After Training: Support sessions depend on the package.",
        "Content Ownership: Training material IP remains with MA Creation.",
      ],
    },
  },
];
const faqs = [
  [
    "What services does MA Creation provide on the GeM Portal?",
    "Registration, product & service listing, catalog management, bid and reverse-auction support, OEM/vendor assistance, and ongoing account management.",
  ],
  [
    "How can MA Creation help me with GeM registration?",
    "We verify your documents, complete the seller or buyer registration support process, and confirm login access after complete documents are received.",
  ],
  [
    "Does MA Creation assist with bid and reverse auction participation?",
    "Yes — from eligibility checks and documentation to pricing strategy and final bid submission.",
  ],
  [
    "What type of GeM training programs does MA Creation offer?",
    "Five tiers from the Mastery Program through Corporate Training, covering registration, listings, bidding and compliance.",
  ],
  [
    "Can MA Creation manage my complete GeM account?",
    "Yes — managed service packages include catalog operations, tender filing and support according to the selected package.",
  ],
  [
    "How can I start working with MA Creation?",
    "Book a free live demo or create an account and the team can follow up.",
  ],
].map((x, i) => ({ question: x[0], answer: x[1], order: i }));

await connectDB();
await Service.deleteMany({});
await Plan.deleteMany({});
await Page.deleteMany({});
await FAQ.deleteMany({});
await Service.insertMany(services);
await Plan.insertMany(plans);
await Page.insertMany(pages);
await FAQ.insertMany(faqs);
if (!env.adminEmail || !env.adminPassword) throw new Error("ADMIN_EMAIL & ADMIN_PASSWORD missing in .env");
const passwordHash = await hashPassword(env.adminPassword);
await User.findOneAndUpdate(
  { email: env.adminEmail },
  {
    $set: {
      name: "MA Creation Admin",
      phone: "9999999999",
      company: "MA Creation",
      passwordHash,
      role: "admin",
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      isEmailVerified: true,
      emailVerifiedAt: new Date(),
      emailDeliveryBlocked: false,
    },
        $unset: { unverifiedExpiresAt: 1 },
  },
  { upsert: true, new: true }
);
await SiteSettings.findOneAndUpdate(
  { key: "brand" },
  {
    key: "brand",
    value: {
      name: "MA Creation",
      email: "hello@macreation.in",
      phone: "+91-XXXXX-XXXXX",
      support: "24 × 7",
      address: "Charkhi Dadri, Haryana, India",
    },
  },
  { upsert: true, new: true },
);
await SiteSettings.findOneAndUpdate(
  { key: "theme" },
  {
    key: "theme",
    value: {
      primary: "#5B4FE0",
      primaryDark: "#4038A8",
      secondary: "#2E8C82",
      secondaryDark: "#1F5F58",
      accent: "#BFF4DE",
      accent2: "#9FD8E8",
      background: "#F3F8F5",
      backgroundAlt: "#E9F3ED",
      backgroundSoft: "#DCEAE2",
      surface: "#FFFFFF",
      text: "#0A0A12",
      textSoft: "#15141F",
      muted: "#667085",
      border: "#D6E0DB",
      success: "#2E8C82",
      warning: "#B7791F",
      danger: "#A6402E",
      shadow: "#0B1F3A",
      fontFamily: '"IBM Plex Sans", "Segoe UI", sans-serif',
      sectionFonts: {},
    },
  },
  { upsert: true, new: true },
);
console.log(
  `Seeded ${services.length} services, ${plans.length} plans, ${pages.length} pages and ${faqs.length} FAQs`,
);
await mongoose.disconnect();
