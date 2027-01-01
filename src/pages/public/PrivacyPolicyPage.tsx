import { Link } from 'react-router-dom';
import { ChevronRight, ShieldCheck } from 'lucide-react';
import { PageTransition } from '@/components/PageTransition';
import { AnimateOnScroll } from '@/components/AnimateOnScroll';
import { fadeUp } from '@/lib/animations';
import { SEOMeta } from '@/components/SEOMeta';

export default function PrivacyPolicyPage() {
  return (
    <PageTransition>
      <SEOMeta
        title="Privacy Policy | 99 Care Home Healthcare"
        description="Read our privacy policy to understand how 99 Care handles your personal information with respect and care."
        canonical="https://www.99care.org/privacy"
      />
      <div className="w-full">
        {/* HERO SECTION */}
        <section className="pt-32 pb-16 px-6 text-center bg-white dark:bg-slate-950 border-b border-gray-100 dark:border-slate-800">
          <div className="max-w-3xl mx-auto">
            <AnimateOnScroll variants={{ hidden: { opacity: 0 }, visible: { opacity: 1, transition: { duration: 0.5 } } }}>
              <div className="text-sm text-gray-400 mb-6 flex justify-center items-center gap-2">
                <Link to="/" className="hover:text-brand-blue transition-colors">Home</Link>
                <ChevronRight className="w-4 h-4" />
                <span className="text-gray-900 dark:text-white font-medium">Privacy Policy</span>
              </div>
              <ShieldCheck className="w-12 h-12 text-brand-blue mx-auto mb-6" />
            </AnimateOnScroll>
            <AnimateOnScroll variants={fadeUp} delay={0.1}>
              <h1 className="text-4xl md:text-5xl font-extrabold text-gray-900 dark:text-white mb-6 tracking-tight">
                Privacy Policy
              </h1>
            </AnimateOnScroll>
            <AnimateOnScroll variants={fadeUp} delay={0.2}>
              <p className="text-lg text-gray-500 dark:text-gray-400 font-light">
                Your privacy is important to us. Learn how we protect and manage your data.
              </p>
            </AnimateOnScroll>
          </div>
        </section>

        {/* CONTENT SECTION */}
        <section className="py-20 bg-white dark:bg-slate-950">
          <div className="container mx-auto px-6 max-w-4xl">
            <div className="prose prose-slate dark:prose-invert max-w-none">
              <p className="text-gray-600 dark:text-gray-400 leading-relaxed mb-8">
                Your privacy is important to us. It is the policy of 99CARE Helping Hand to respect your privacy regarding any information we may collect from you across our website (<a href="https://www.99care.org" className="text-brand-blue hover:underline">https://www.99care.org</a>) and our official mobile applications (<strong>99 Care Client</strong> and <strong>99 Care Staff</strong>).
              </p>

              {/* Separated Mobile Applications Privacy Sections */}
              <div className="not-prose grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
                <div
                  id="client-app"
                  className="rounded-2xl border border-teal-200 dark:border-teal-800/60 bg-teal-50/40 dark:bg-slate-900 p-6 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-teal-100 dark:border-slate-800 pb-3">
                    <div>
                      <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                        Mobile App 1 · Client &amp; Family Portal
                      </span>
                      <h2 className="text-xl font-bold text-gray-900 dark:text-white mt-0.5">
                        99 Care Client
                      </h2>
                    </div>
                    <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-white dark:bg-slate-800 border border-teal-200 dark:border-slate-700 text-gray-600 dark:text-gray-300">
                      org.care99.clientportal
                    </span>
                  </div>

                  <ul className="space-y-2.5 text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                    <li>
                      <strong className="text-gray-900 dark:text-white">Account &amp; OTP Login:</strong> Uses your registered mobile number, name, and service address to verify portal access via one-time SMS passcode (OTP) and display active care details.
                    </li>
                    <li>
                      <strong className="text-gray-900 dark:text-white">Location (When-in-Use Only):</strong> Precise GPS coordinates are accessed only when you explicitly tap <em>Save Home Location</em> so caregiver QR check-ins can verify proximity (within 500 meters) to the care residence. No background location tracking is performed.
                    </li>
                    <li>
                      <strong className="text-gray-900 dark:text-white">Camera &amp; Photos (Optional):</strong> Accessed only if you choose to upload a payment proof image for offline/UTR bank transfers.
                    </li>
                    <li>
                      <strong className="text-gray-900 dark:text-white">Payments (Razorpay):</strong> Online deposit and monthly bill payments are processed securely through Razorpay (UPI, cards, netbanking). 99 Care stores only payment reference IDs and invoice status—never your card PIN or bank credentials.
                    </li>
                  </ul>
                </div>

                <div
                  id="staff-app"
                  className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900 p-6 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                    <div>
                      <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Mobile App 2 · Caregiver Companion
                      </span>
                      <h2 className="text-xl font-bold text-gray-900 dark:text-white mt-0.5">
                        99 Care Staff
                      </h2>
                    </div>
                    <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-gray-600 dark:text-gray-300">
                      org.care99.staffattendance
                    </span>
                  </div>

                  <ul className="space-y-2.5 text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                    <li>
                      <strong className="text-gray-900 dark:text-white">Staff Credentials &amp; Profile:</strong> Uses Employee ID/registered mobile number and coordinator-issued 4-digit PIN to display assigned shifts, attendance logs, earnings, advance deductions, and verified staff details.
                    </li>
                    <li>
                      <strong className="text-gray-900 dark:text-white">Camera (QR &amp; Live Selfie Punch):</strong> Used exclusively to scan the client&apos;s rotating attendance QR code or capture a live check-in/check-out selfie when the client is unavailable for QR scanning.
                    </li>
                    <li>
                      <strong className="text-gray-900 dark:text-white">Location (When-in-Use Only):</strong> GPS coordinates are captured solely at the moment of Check-In or Check-Out to confirm duty attendance within the patient residence geofence (500m). Continuous background tracking is never enabled.
                    </li>
                    <li>
                      <strong className="text-gray-900 dark:text-white">Zero Third-Party Ads or Tracking:</strong> Neither app includes third-party advertising networks or cross-app tracking SDKs, and all network requests are encrypted in transit over HTTPS/TLS.
                    </li>
                  </ul>
                </div>
              </div>

              <div className="space-y-12">
                <div>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Website Information Collection (99care.org)</h2>
                  <p className="text-gray-600 dark:text-gray-400 leading-relaxed">
                    We only request personal information when it is genuinely needed to provide a service to you. Information is collected by fair and lawful means, with your knowledge and consent. We will always explain why we are collecting it and how it will be used.
                  </p>
                </div>

                <div id="data-deletion">
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Account &amp; Data Deletion Requests</h2>
                  <p className="text-gray-600 dark:text-gray-400 leading-relaxed">
                    Clients and caregivers may request deactivation of their app portal access or deletion of associated personal data (such as stored attendance selfies, phone numbers, or portal sessions, subject to statutory billing and payroll retention laws) at any time via our support page at <a href="https://www.99care.org/contact" className="text-brand-blue hover:underline">https://www.99care.org/contact</a>, by emailing <a href="mailto:99careforyou@gmail.com" className="text-brand-blue hover:underline">99careforyou@gmail.com</a>, or by calling <strong>+91 90161 16564</strong>. Verified deletion requests are processed within 7 business days.
                  </p>
                </div>

                <div>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Data Retention & Protection</h2>
                  <p className="text-gray-600 dark:text-gray-400 leading-relaxed">
                    We retain collected information only for as long as necessary to deliver the requested service. Any data we store is protected by commercially acceptable measures to prevent loss, theft, unauthorized access, disclosure, copying, use, or modification.
                  </p>
                </div>

                <div>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Information Sharing</h2>
                  <p className="text-gray-600 dark:text-gray-400 leading-relaxed">
                    We do not share personally identifiable information publicly or with third parties, except when required by law.
                  </p>
                </div>

                <div>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Third‑Party Links</h2>
                  <p className="text-gray-600 dark:text-gray-400 leading-relaxed">
                    Our website may contain links to external sites not operated by us. Please note that we have no control over the content and practices of these sites and cannot accept responsibility or liability for their privacy policies.
                  </p>
                </div>

                <div>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Your Choices</h2>
                  <p className="text-gray-600 dark:text-gray-400 leading-relaxed">
                    You are free to decline our request for personal information, with the understanding that we may be unable to provide some services you desire.
                  </p>
                </div>

                <div>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Acceptance of Policy</h2>
                  <p className="text-gray-600 dark:text-gray-400 leading-relaxed">
                    Continued use of our website will be regarded as acceptance of our practices regarding privacy and personal information. If you have any questions about how we handle user data, please contact us.
                  </p>
                </div>

                <div className="pt-8 border-t border-gray-100 dark:border-slate-800">
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    This policy is effective from February 2, 2023.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </PageTransition>
  );
}
