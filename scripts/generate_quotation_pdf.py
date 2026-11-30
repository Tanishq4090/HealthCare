import os
import base64
import subprocess

# Paths
WORKSPACE = "/Users/tanishqkachiwala/Downloads/Design/healthcare"
LOGO_PATH = os.path.join(WORKSPACE, "public/99care-logo-transparent.png")
OUTPUT_HTML = "/tmp/quotation_99care.html"
OUTPUT_PDF = os.path.join(WORKSPACE, "QUOTATION_99CARE_CLIENT_AND_WORKER_APPS.pdf")

# Read base64 logo
with open(LOGO_PATH, "rb") as f:
    logo_b64 = base64.b64encode(f.read()).decode("utf-8")

html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Quotation: 99 Care Dual Application Ecosystem</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

    @page {{
      size: A4;
      margin: 14mm 14mm 14mm 14mm;
      @bottom-right {{
        content: counter(page) " / " counter(pages);
      }}
    }}

    * {{
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }}

    body {{
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #1e293b;
      background: #ffffff;
      line-height: 1.45;
      font-size: 11pt;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }}

    .header {{
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 14px;
      border-bottom: 2px solid #0d9488;
      margin-bottom: 16px;
    }}

    .header-brand {{
      display: flex;
      align-items: center;
      gap: 14px;
    }}

    .header-brand img {{
      height: 48px;
      object-fit: contain;
    }}

    .header-divider {{
      width: 1.5px;
      height: 36px;
      background: #cbd5e1;
    }}

    .company-subtitle {{
      font-size: 9pt;
      color: #0d9488;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      line-height: 1.3;
    }}

    .quote-badge-box {{
      text-align: right;
    }}

    .quote-badge {{
      display: inline-block;
      background: #f0fdfa;
      border: 1px solid #99f6e4;
      color: #0f766e;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 9pt;
      font-weight: 700;
      margin-bottom: 4px;
    }}

    .quote-meta-line {{
      font-size: 8.5pt;
      color: #64748b;
    }}

    .meta-cards {{
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
    }}

    .meta-card {{
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 14px;
    }}

    .meta-card .label {{
      font-size: 8pt;
      text-transform: uppercase;
      font-weight: 700;
      color: #64748b;
      margin-bottom: 4px;
      letter-spacing: 0.04em;
    }}

    .meta-card .title {{
      font-size: 11pt;
      font-weight: 700;
      color: #0f172a;
    }}

    .meta-card .sub {{
      font-size: 9pt;
      color: #475569;
    }}

    .section-title {{
      font-size: 12pt;
      font-weight: 800;
      color: #0f172a;
      margin-top: 14px;
      margin-bottom: 8px;
      display: flex;
      align-items: center;
      gap: 8px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
    }}

    .section-title .pill {{
      display: inline-block;
      width: 4px;
      height: 14px;
      background: #0d9488;
      border-radius: 2px;
    }}

    p.lead {{
      font-size: 9.5pt;
      color: #334155;
      margin-bottom: 12px;
      line-height: 1.5;
    }}

    /* Architecture diagram card */
    .arch-card {{
      background: #f0fdfa;
      border: 1px dashed #5eead4;
      border-radius: 8px;
      padding: 10px 14px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-around;
      align-items: center;
      text-align: center;
      font-size: 8.5pt;
    }}

    .arch-step {{
      flex: 1;
      padding: 0 6px;
    }}

    .arch-step strong {{
      display: block;
      color: #0f766e;
      font-size: 9pt;
      margin-bottom: 2px;
    }}

    .arch-arrow {{
      color: #0d9488;
      font-weight: 800;
      font-size: 12pt;
    }}

    /* Apps breakdown */
    .app-box {{
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      margin-bottom: 14px;
      overflow: hidden;
      page-break-inside: avoid;
      break-inside: avoid;
    }}

    .app-box-header {{
      background: #0f172a;
      color: #ffffff;
      padding: 8px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }}

    .app-box-header.worker {{
      background: #0f766e;
    }}

    .app-title-group h3 {{
      font-size: 11pt;
      font-weight: 700;
      letter-spacing: -0.01em;
    }}

    .app-title-group span {{
      font-size: 8pt;
      color: #94a3b8;
      font-weight: 500;
    }}

    .app-box-header.worker .app-title-group span {{
      color: #ccfbf1;
    }}

    .app-badges {{
      display: flex;
      align-items: center;
      gap: 8px;
    }}

    .app-timeline-pill {{
      background: rgba(255, 255, 255, 0.16);
      border: 1px solid rgba(255, 255, 255, 0.35);
      color: #ffffff;
      padding: 3px 8px;
      border-radius: 6px;
      font-size: 8pt;
      font-weight: 700;
      letter-spacing: 0.02em;
      white-space: nowrap;
    }}

    .app-price-tag {{
      background: rgba(255, 255, 255, 0.22);
      border: 1px solid rgba(255, 255, 255, 0.4);
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 10.5pt;
      font-weight: 800;
      color: #ffffff;
      white-space: nowrap;
    }}

    .features-grid {{
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      padding: 10px 14px;
      background: #ffffff;
    }}

    .feature-item {{
      font-size: 8.5pt;
      color: #334155;
      display: flex;
      gap: 6px;
      line-height: 1.35;
    }}

    .feature-item .icon {{
      color: #0d9488;
      font-weight: 800;
      font-size: 9pt;
      flex-shrink: 0;
    }}

    .feature-item strong {{
      color: #0f172a;
    }}

    /* Table */
    table.cost-table {{
      width: 100%;
      border-collapse: collapse;
      margin-top: 6px;
      margin-bottom: 12px;
      font-size: 9pt;
      page-break-inside: avoid;
      break-inside: avoid;
    }}

    table.cost-table th {{
      background: #f1f5f9;
      color: #0f172a;
      text-align: left;
      padding: 6px 8px;
      font-weight: 700;
      font-size: 8pt;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      border-bottom: 2px solid #cbd5e1;
    }}

    table.cost-table td {{
      padding: 6px 8px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: middle;
      font-size: 8.5pt;
    }}

    table.cost-table tr:nth-child(even) td {{
      background: #f8fafc;
    }}

    .cost-table .total-row td {{
      background: #f0fdfa !important;
      border-top: 2px solid #0d9488;
      border-bottom: 2px solid #0d9488;
      font-size: 9.5pt;
      font-weight: 800;
      color: #0f766e;
    }}

    /* Milestones Grid */
    .milestones-grid {{
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 8px;
      margin-bottom: 8px;
      page-break-inside: avoid;
      break-inside: avoid;
    }}

    .milestone-box {{
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 6px 8px;
      text-align: center;
    }}

    .milestone-box .stage-tag {{
      display: inline-block;
      background: #0f766e;
      color: #ffffff;
      font-size: 6.8pt;
      font-weight: 800;
      padding: 1.5px 5px;
      border-radius: 3px;
      margin-bottom: 3px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }}

    .milestone-box .pct {{
      font-size: 12pt;
      font-weight: 800;
      color: #0d9488;
      line-height: 1.1;
    }}

    .milestone-box .val {{
      font-size: 9pt;
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 2px;
    }}

    .milestone-box .desc {{
      font-size: 7.2pt;
      color: #64748b;
      line-height: 1.25;
    }}

    /* Addons */
    .addon-banner {{
      background: #fffbeb;
      border: 1px solid #fde68a;
      border-radius: 6px;
      padding: 6px 10px;
      margin-bottom: 8px;
      font-size: 8pt;
      color: #92400e;
      page-break-inside: avoid;
      break-inside: avoid;
    }}

    .addon-banner strong {{
      color: #78350f;
    }}

    /* Terms */
    .terms-list {{
      font-size: 7.8pt;
      color: #475569;
      padding-left: 14px;
      margin-bottom: 8px;
      line-height: 1.35;
      page-break-inside: avoid;
      break-inside: avoid;
    }}

    /* Signature Block */
    .sig-section {{
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-top: 6px;
      page-break-inside: avoid;
      break-inside: avoid;
    }}

    .sig-box {{
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      background: #ffffff;
    }}

    .sig-box-title {{
      font-size: 8pt;
      font-weight: 700;
      text-transform: uppercase;
      color: #0f172a;
      margin-bottom: 6px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 3px;
    }}

    .sig-line {{
      height: 32px;
      display: flex;
      align-items: flex-end;
      margin-bottom: 4px;
    }}

    .physical-sign-space {{
      width: 100%;
      border-bottom: 1px dashed #94a3b8;
      height: 24px;
    }}

    .sig-field {{
      font-size: 7.5pt;
      color: #64748b;
      margin-bottom: 2px;
    }}

    .sig-field strong {{
      color: #0f172a;
    }}

    .page-break {{
      page-break-before: always;
      break-before: page;
    }}
  </style>
</head>
<body>

  <!-- HEADER -->
  <div class="header">
    <div class="header-brand">
      <img src="data:image/png;base64,{logo_b64}" alt="99 Care Logo" />
      <div class="header-divider"></div>
      <div class="company-subtitle">
        Home Healthcare &<br>Support Services
      </div>
    </div>
    <div class="quote-badge-box">
      <div class="quote-badge">OFFICIAL QUOTATION</div>
      <div class="quote-meta-line">Ref: <strong>QTN-99C-2026-APP-002</strong></div>
      <div class="quote-meta-line">Date: <strong>November 19, 2026</strong></div>
      <div class="quote-meta-line">Validity: <strong>15 Days (Dec 04, 2026)</strong></div>
      <div class="quote-meta-line" style="color: #0f766e; font-weight: 700;">Delivery: <strong>Up to 1 Month (3 – 4 Weeks)</strong></div>
    </div>
  </div>

  <!-- META CARDS -->
  <div class="meta-cards">
    <div class="meta-card">
      <div class="label">Client Information</div>
      <div class="title">99 Care Home Healthcare</div>
      <div class="sub"><strong>Attn: Mr. Divyesh Patel</strong> (Director / Owner)</div>
      <div class="sub">Surat, Gujarat, India</div>
    </div>
    <div class="meta-card">
      <div class="label">Developer & Timeline Commitment</div>
      <div class="title">Tanishq Kachiwala — Lead Developer</div>
      <div class="sub"><strong>Committed Delivery:</strong> <span style="color: #0f766e; font-weight: 700;">Up to 1 Month (3 – 4 Weeks)</span></div>
      <div class="sub">Direct Integration with 99Care OS & Supabase</div>
    </div>
  </div>

  <!-- 1. EXECUTIVE SUMMARY & ARCHITECTURE -->
  <div class="section-title">
    <div class="pill"></div>
    <span>1. Executive Summary & Zero-Tamper Architecture</span>
  </div>
  <p class="lead">
    To eliminate shift attendance disputes, secure client deposits, and provide live transparency to patients and their families, this proposal outlines the turnkey development of <strong>two lightweight, high-performance Progressive Web Applications (PWAs)</strong>. By leveraging PWAs, clients and field caregivers install the apps in 1 click via an "Add to Home Screen" prompt with zero App Store friction.
  </p>

  <div class="arch-card">
    <div class="arch-step">
      <strong>1. Client Portal</strong>
      Generates dynamic, daily-salted QR code on patient's device
    </div>
    <div class="arch-arrow">&rarr;</div>
    <div class="arch-step">
      <strong>2. Staff Attendance App</strong>
      Caregiver scans QR + logs GPS coordinates at home
    </div>
    <div class="arch-arrow">&rarr;</div>
    <div class="arch-step">
      <strong>3. Central Supabase RPC</strong>
      Cryptographic validation, anti-spoof checks & auto-logging
    </div>
    <div class="arch-arrow">&rarr;</div>
    <div class="arch-step">
      <strong>4. 99Care OS Admin</strong>
      Live duty tracker updates & monthly invoice generated
    </div>
  </div>

  <!-- 2. APPS BREAKDOWN -->
  <div class="section-title">
    <div class="pill"></div>
    <span>2. Divided Scope & Feature Specifications</span>
  </div>

  <!-- APP 1 -->
  <div class="app-box">
    <div class="app-box-header">
      <div class="app-title-group">
        <h3>Application 1: 99 Care Client Portal (Customer PWA)</h3>
        <span>Target Users: Patients, Family Guardians & Decision-Makers</span>
      </div>
      <div class="app-badges">
        <div class="app-timeline-pill">⏱ 1 – 2 Weeks</div>
        <div class="app-price-tag">₹ 22,000.00</div>
      </div>
    </div>
    <div class="features-grid">
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>Frictionless Mobile Auth:</strong> 1-tap mobile number login with OTP or direct WhatsApp access link.</div>
      </div>
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>Dynamic Anti-Fraud QR:</strong> Generates secure daily-salted QR code on client screen; stops screenshot sharing.</div>
      </div>
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>Caregiver Profile & Live Status:</strong> Caregiver photo, verified ID card, and live on-duty shift indicator.</div>
      </div>
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>Deposit & Invoice Tracker:</strong> Real-time ₹15,000 deposit status, verified attendance ledger, and PDF receipts.</div>
      </div>
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>Payment Proof Submission:</strong> Direct interface for families to submit UTR numbers or transaction receipts.</div>
      </div>
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>Service Specifications:</strong> Clear display of active shift (10-hr / 24-hr) and care protocols.</div>
      </div>
    </div>
  </div>

  <!-- APP 2 -->
  <div class="app-box">
    <div class="app-box-header worker">
      <div class="app-title-group">
        <h3>Application 2: Caregiver Attendance App (Staff Field PWA)</h3>
        <span>Target Users: Caregivers, Japa Maids, and In-Home Nurses</span>
      </div>
      <div class="app-badges">
        <div class="app-timeline-pill">⏱ 2 – 3 Weeks</div>
        <div class="app-price-tag">₹ 26,000.00</div>
      </div>
    </div>
    <div class="features-grid">
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>Simple Caregiver Login:</strong> Phone number + 4-digit PIN with persistent device login.</div>
      </div>
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>Trilingual Visual UI:</strong> Full Gujarati, Hindi, and English interfaces with high-contrast icon buttons.</div>
      </div>
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>High-Speed Camera QR Scanner:</strong> 1-second scanner auto-detecting START (Check-in) and END (Check-out).</div>
      </div>
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>Assignment Verification Gate:</strong> Validates official staff assignment before recording attendance.</div>
      </div>
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>GPS Geotagging Safeguard:</strong> Automatically captures GPS coordinates to confirm physical presence at patient's residence.</div>
      </div>
      <div class="feature-item">
        <span class="icon">&#10003;</span>
        <div><strong>Shift Card & Route Navigation:</strong> Today's patient assignment card with 1-tap Google Maps route directions.</div>
      </div>
    </div>
  </div>

  <!-- 3. COMMERCIAL SCHEDULE -->
  <div class="section-title page-break">
    <div class="pill"></div>
    <span>3. Itemized Investment & Commercial Schedule</span>
  </div>

  <table class="cost-table">
    <thead>
      <tr>
        <th style="width: 32%;">Component / Application</th>
        <th style="width: 40%;">Deliverables Included</th>
        <th style="width: 13%; text-align: center;">Timeline</th>
        <th style="width: 15%; text-align: right;">Cost (INR)</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>App 1: 99 Care Client Portal</strong></td>
        <td>Customer PWA, OTP/WhatsApp login, dynamic QR generator, live duty indicator, deposit tracker, invoices & UTR upload.</td>
        <td style="text-align: center; font-weight: 700; color: #0f766e; font-size: 8.5pt;">1 – 2 Weeks</td>
        <td style="text-align: right; font-weight: 700;">₹ 22,000.00</td>
      </tr>
      <tr>
        <td><strong>App 2: Caregiver Attendance App</strong></td>
        <td>Staff PWA, 4-digit PIN, Gujarati/Hindi/English UI, camera QR scanner, GPS geotagging, shift card & Google Maps navigation.</td>
        <td style="text-align: center; font-weight: 700; color: #0f766e; font-size: 8.5pt;">2 – 3 Weeks</td>
        <td style="text-align: right; font-weight: 700;">₹ 26,000.00</td>
      </tr>
      <tr>
        <td><strong>Backend & System Integration</strong></td>
        <td>Supabase QR verification RPC, cryptographic token signing, RLS data isolation, and live sync with 99Care OS Admin.</td>
        <td style="text-align: center; font-weight: 600; color: #64748b; font-size: 8.5pt;">Parallel</td>
        <td style="text-align: right; font-weight: 600; color: #0d9488;">INCLUDED</td>
      </tr>
      <tr>
        <td><strong>Warranty & Operational Handover</strong></td>
        <td>30 Days post-launch technical warranty, production deployment, admin walkthrough, and staff training material.</td>
        <td style="text-align: center; font-weight: 600; color: #64748b; font-size: 8.5pt;">30 Days</td>
        <td style="text-align: right; font-weight: 600; color: #0d9488;">INCLUDED</td>
      </tr>
      <tr class="total-row">
        <td><strong>TOTAL TURNKEY DELIVERY</strong></td>
        <td><strong>Both operational apps integrated with 99Care OS</strong></td>
        <td style="text-align: center; font-weight: 800; color: #0f766e; font-size: 8.5pt;">UP TO 1 MONTH</td>
        <td style="text-align: right;"><strong>₹ 48,000.00</strong></td>
      </tr>
    </tbody>
  </table>

  <!-- 4. MILESTONES -->
  <div class="section-title">
    <div class="pill"></div>
    <span>4. Delivery Milestones & Payment Terms</span>
  </div>

  <div class="milestones-grid">
    <div class="milestone-box">
      <div class="stage-tag">Day 0 (Kickoff)</div>
      <div class="pct">50%</div>
      <div class="val">₹ 24,000.00</div>
      <div class="desc"><strong>Mobilization Advance:</strong> Due upon agreement signing to commence UI design & database RPC architecture.</div>
    </div>
    <div class="milestone-box">
      <div class="stage-tag">Days 14 – 16 (Demo Stage)</div>
      <div class="pct">30%</div>
      <div class="val">₹ 14,400.00</div>
      <div class="desc"><strong>Functional Demo:</strong> Interactive test demo of Client QR generation and Caregiver QR scan on test phones.</div>
    </div>
    <div class="milestone-box">
      <div class="stage-tag">Days 25 – 30 (Handover)</div>
      <div class="pct">20%</div>
      <div class="val">₹ 9,600.00</div>
      <div class="desc"><strong>Production Handover:</strong> Production deployment, live domain binding, and operational training.</div>
    </div>
  </div>

  <!-- ADDON BANNER -->
  <div class="addon-banner">
    <strong>Optional Add-On Extensions (Separately Available):</strong><br>
    &bull; <strong>Direct UPI / Razorpay Gateway Integration (₹ 8,500):</strong> Instant "Pay Now" button in Client Portal for Google Pay / PhonePe / Cards.<br>
    &bull; <strong>Google Play Store Native APK (₹ 8,000):</strong> Standalone Android APK packaging for Play Store distribution.
  </div>

  <!-- TERMS -->
  <div class="section-title">
    <div class="pill"></div>
    <span>5. Terms & Guarantees</span>
  </div>
  <ul class="terms-list">
    <li><strong>Committed Turnkey Timeline:</strong> Complete delivery of both operational applications within <strong>up to 1 month (3 – 4 calendar weeks)</strong> from kickoff & advance payment.</li>
    <li><strong>Intellectual Property:</strong> 99 Care receives a perpetual, non-exclusive license to use the developed software for internal operations.</li>
    <li><strong>Infrastructure Continuity:</strong> Connects directly to existing Supabase cloud infrastructure; no added monthly server licensing costs.</li>
    <li><strong>Support:</strong> Includes 30 days of complimentary technical support to guarantee smooth field adoption.</li>
  </ul>

  <!-- SIGNATURES -->
  <div class="sig-section">
    <div class="sig-box">
      <div class="sig-box-title">Prepared & Submitted By</div>
      <div class="sig-line">
        <div class="physical-sign-space"></div>
      </div>
      <div class="sig-field"><strong>Authorized Signature:</strong> ______________________</div>
      <div class="sig-field"><strong>Name:</strong> Tanishq Kachiwala</div>
      <div class="sig-field">Lead Developer & Technology Integration Partner</div>
      <div class="sig-field" style="color: #0f766e; font-size: 7.5pt;">(Developer of 99Care OS & Public Web Platform)</div>
      <div class="sig-field">Date: November 19, 2026</div>
    </div>
    <div class="sig-box">
      <div class="sig-box-title">Accepted & Authorized for 99 Care</div>
      <div class="sig-line">
        <div class="physical-sign-space"></div>
      </div>
      <div class="sig-field"><strong>Authorized Signatory:</strong> ______________________</div>
      <div class="sig-field"><strong>Name:</strong> Mr. Divyesh Patel</div>
      <div class="sig-field"><strong>Designation:</strong> Director / Owner, 99 Care</div>
      <div class="sig-field"><strong>Organization:</strong> 99 Care Home Healthcare & Support Services</div>
      <div class="sig-field">Date: _______________________________________</div>
    </div>
  </div>

</body>
</html>
"""

with open(OUTPUT_HTML, "w", encoding="utf-8") as f:
    f.write(html)

print("HTML generated successfully at", OUTPUT_HTML)

cmd = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "--headless=new",
    "--disable-gpu",
    "--no-pdf-header-footer",
    f"--print-to-pdf={OUTPUT_PDF}",
    OUTPUT_HTML
]

res = subprocess.run(cmd, capture_output=True, text=True)
print("Chrome execution finished with exit code:", res.returncode)
if os.path.exists(OUTPUT_PDF):
    size = os.path.getsize(OUTPUT_PDF)
    print(f"SUCCESS: PDF created at {OUTPUT_PDF} ({size} bytes)")
else:
    print("FAILED to create PDF:", res.stderr)
