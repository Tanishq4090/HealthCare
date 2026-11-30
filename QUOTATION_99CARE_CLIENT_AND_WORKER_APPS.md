---
title: "Quotation for 99 Care: Client Portal & Caregiver Attendance Apps"
date: "2026-11-19"
reference_no: "QTN-99C-2026-APP-002"
client: "99 Care Home Healthcare & Support Services"
location: "Surat, Gujarat, India"
---

# **QUOTATION: DUAL APPLICATION ECOSYSTEM**
### **Client Portal (PWA) & Caregiver Field Attendance App (PWA)**

**Quotation Reference:** QTN-99C-2026-APP-002  
**Date of Issue:** November 19, 2026  
**Valid Until:** December 04, 2026 (15 Days)  
**Total Turnkey Delivery Timeline:** **Up to 1 Month (3 – 4 Calendar Weeks) from Kickoff**  
**Client / Recipient:** Mr. Divyesh Patel (Director / Owner), **99 Care Home Healthcare & Support Services**, Surat, Gujarat  
**Prepared & Submitted By:** Tanishq Kachiwala — Lead Developer & Technology Integration Partner *(Creator of 99Care OS & Public Web Platform)*  

---

## **1. Executive Summary**

To eliminate operational friction, reduce caregiver attendance disputes, and provide complete transparency to patients and their families, this proposal details the development and deployment of **two purpose-built mobile applications** natively connected to your existing **99Care OS** backend.

Both applications will be developed as **high-performance Progressive Web Applications (PWAs)**. This ensures zero friction: users do not need to download bloated APKs from app stores; instead, they install the apps in 1 click directly onto their phone's home screen via an **"Add to Home Screen"** prompt with full offline-ready capability and automatic updates.

---

## **2. Architecture Overview & Zero-Tamper QR Protocol**

```
 ┌───────────────────────────┐                ┌───────────────────────────┐
 │        APPLICATION 1      │                │        APPLICATION 2      │
 │    99 Care Client Portal  │                │  Caregiver Attendance App │
 │    (Patient / Family UI)  │                │      (Staff Field UI)     │
 └─────────────┬─────────────┘                └─────────────┬─────────────┘
               │                                            │
               │ Generates Dynamic                          │ Scans Client QR +
               │ Anti-Fraud QR Code                         │ Logs GPS Coordinates
               ▼                                            ▼
 ┌────────────────────────────────────────────────────────────────────────┐
 │                      CENTRAL SUPABASE CLOUD & RPC                      │
 │  - Verifies Active Staff Assignment                                    │
 │  - Validates Cryptographic QR Hash (Expires to stop screenshot fraud)  │
 │  - Checks Physical Geolocation against Client Residence Coordinates    │
 │  - Auto-updates 'attendance' table (check_in_method = 'qr')            │
 └───────────────────────────────────┬────────────────────────────────────┘
                                     │
                                     ▼
 ┌────────────────────────────────────────────────────────────────────────┐
 │                      99CARE OS ADMIN DASHBOARD                         │
 │  - Live Duty Tracker updates in real time                              │
 │  - Attendance-gated monthly billing calculates automatically           │
 └────────────────────────────────────────────────────────────────────────┘
```

---

## **3. Divided Cost & Scope Breakdown per Application**

### **App 1: 99 Care Client Portal (Customer PWA)**
*Dedicated portal for patients and family members to track services, verify staff, and manage finances.*

* **Investment:** **₹ 22,000.00**
* **Development Timeline:** **1 – 2 Weeks**
* **Target Users:** Patients, Guardians, and Family decision-makers

#### **Included Deliverables & Capabilities:**
1. **Frictionless Mobile Authentication:**
   * One-tap login via mobile phone number with OTP or secure direct-access token sent over WhatsApp / SMS.
   * Eliminates complex passwords for elderly family members.
2. **Caregiver Profile & Live Duty Status:**
   * Displays the assigned caregiver’s verified profile, name, photo, and emergency contact.
   * Real-time shift status indicator (e.g., *"Pooja Patel checked in at 08:02 AM — On Duty"*).
   * Active care details (Shift: 10-Hour / 24-Hour, Service: Elderly Care / Baby Care / Japa Care).
3. **Dynamic Anti-Fraud Client QR Code Generator:**
   * High-contrast QR code rendered on the client's screen for daily scanning.
   * **Anti-Screenshot Protection:** QR data dynamically rotates and combines `client_id + date + cryptographic secret hash`. Staff cannot save a screenshot from yesterday or scan from home.
4. **Deposit Tracker & Refund Ledger:**
   * Transparent view of the client's security deposit (₹15,000 baseline) with status indicators: *Deposit Active*, *Held*, or *Refund / Adjustment in Process*.
5. **Monthly Invoicing & Verified Attendance Ledger:**
   * Monthly invoice breakdown auto-calculated from verified caregiver attendance days.
   * Real-time billing status: *Paid*, *Pending*, or *Overdue*.
   * In-app invoice viewing and clean PDF receipt download.
6. **Payment Proof & UTR Submission:**
   * Direct interface for family members to submit transaction UTR numbers or upload payment screenshots for rapid admin verification.

---

### **App 2: Caregiver / Worker Attendance App (Staff PWA)**
*Field utility tailored specifically for caretakers, nurses, and domestic caregivers with zero learning curve.*

* **Investment:** **₹ 26,000.00**
* **Development Timeline:** **2 – 3 Weeks**
* **Target Users:** Caregivers, Japa maids, and In-home Nurses

#### **Included Deliverables & Capabilities:**
1. **Simplified Worker Login:**
   * Caregiver mobile number + 4-digit PIN authentication.
   * Persistent session so field staff only log in once per device.
2. **Trilingual & Visual UI (Gujarati, Hindi, English):**
   * Designed for non-tech-savvy workers with large touch buttons, voice/visual iconography, and full local language support.
3. **High-Speed Camera QR Scanner:**
   * Integrated HTML5 camera scanner that reads the client's dynamic QR code in under 1 second.
   * **Intelligent Shift Detection:** Automatically determines whether the scan represents a **START (Check-in)** or **END (Check-out)** based on the daily assignment state.
4. **Assignment Verification Safeguard:**
   * Cross-references the `staff_assignments` database table immediately upon scan.
   * Rejects check-ins if the caregiver is not officially assigned to that client, preventing unauthorized shift handovers.
5. **GPS Geolocation Tagging (Anti-Spoofing):**
   * Automatically captures device latitude & longitude coordinates during scan.
   * Verifies physical proximity to the patient's home, ensuring staff cannot clock in while traveling or away from the patient.
6. **Daily Shift Card & One-Tap Navigation:**
   * Today’s patient details: Patient Name, Address, and a **1-tap Google Maps button** for route directions.
7. **Monthly Duty Record & Salary Transparency:**
   * Personal shift log displaying total days worked and shifts logged in the current billing cycle, eliminating end-of-month pay disputes.

---

### **Backend Integration & Admin OS Linkage (Included with Both Apps)**
* **Supabase Database Schema & Edge Function:** Specialized RPC endpoint to process, validate, and record QR attendance securely to the `attendance` table (`check_in_method = 'qr'`).
* **Real-Time Admin OS Sync:** Instant reflection on the existing **99Care OS Admin Live Duty Tracker** and CRM boards (`admin.99care.org`).
* **Row Level Security (RLS) Isolation:** Enterprise-grade security policies guaranteeing that clients only access their own records and workers only view their active assignment.
* **Testing & Production Deployment:** End-to-end testing across popular Android and iOS devices, PWA asset caching, and domain setup.

---

## **4. Cost Summary & Investment Schedule**

| Component | Inclusions & Deliverables | Timeline | Cost (INR) |
| :--- | :--- | :---: | :---: |
| **Application 1: Client Portal** | Customer PWA, OTP login, live duty status, dynamic QR code generator, deposit tracker, monthly invoice & UTR upload module. | **1 – 2 Weeks** | **₹ 22,000.00** |
| **Application 2: Worker Attendance App** | Caregiver PWA, PIN login, trilingual UI (Gujarati/Hindi/English), camera QR scanner, GPS geotagging, shift card & Google Maps integration, attendance history. | **2 – 3 Weeks** | **₹ 26,000.00** |
| **Backend Integration & Deployment** | Supabase QR verification RPC, anti-fraud cryptographic hashing, Admin OS real-time sync, RLS security policies, and live production deployment. | **Parallel** | **INCLUDED** |
| **Warranty & Post-Launch Support** | 30 Days of comprehensive post-deployment bug fixing, administrative walkthrough, and staff training. | **30 Days** | **INCLUDED** |
| --- | --- | :---: | --- |
| **TOTAL PROJECT INVESTMENT** | **Turnkey delivery of both operational applications** | **Up to 1 Month (3–4 Wks)** | **₹ 48,000.00** |

*(All costs quoted are exclusive of any applicable government taxes).*

---

## **5. Optional Add-On Extensions (Separately Available)**

The following enhancements are fully compatible and can be added during or post-launch upon request:

1. **Direct UPI & Payment Gateway Integration (Razorpay / Cashfree):**
   * **Cost:** **₹ 8,500.00**
   * Adds an instant *"Pay Now"* button to the Client Portal for automatic settlement of monthly bills and deposits via Google Pay, PhonePe, Paytm, and net banking without manual UTR submission.
2. **Google Play Store Android APK Packaging:**
   * **Cost:** **₹ 8,000.00**
   * Wraps the Worker and/or Client app into a standalone `.apk` for direct Google Play Store listing (Developer account provided by 99 Care).

---

## **6. Delivery Milestones & Staged Rollout Timeline**

* **Total Project Duration:** **Up to 1 Month (3 – 4 Calendar Weeks)** from receipt of advance and project kickoff.
* **Phase-by-Phase Execution Schedule:**
  * **Phase 1 (Week 1 / Days 1 – 7):** Database RPC functions in Supabase, anti-fraud QR cryptographic hashing, and table schema configuration.
  * **Phase 2 (Week 2 / Days 8 – 14):** Client Portal PWA development (dynamic QR generator, ₹15,000 deposit tracker, invoice ledger, UTR upload).
  * **Phase 3 (Weeks 2 – 3 / Days 15 – 21):** Caregiver Attendance App PWA development (multilingual UI, 1-sec camera QR scanner, GPS geolocation tagging, Google Maps shift directions).
  * **Phase 4 (Week 4 / Days 22 – 25):** End-to-end integration testing with existing **99Care OS Admin Live Duty Tracker** and field pilot tests.
  * **Phase 5 (Week 4 / Days 26 – 30):** Production deployment, PWA caching, domain binding, admin walkthrough, and field staff training.

* **Payment Milestone Schedule:**
  * **50% Mobilization Advance (₹ 24,000.00) — Day 0:** Due upon signing of this quotation to commence development and UI design.
  * **30% Interactive Demo Milestone (₹ 14,400.00) — Days 14 – 16 (Mid-Point):** Due upon interactive functional demo of both apps working on test devices (Client QR generation + Worker QR scan validation).
  * **20% Handover & Deployment (₹ 9,600.00) — Days 25 – 30 (Completion):** Due upon live production deployment, Supabase backend hookup, and administrative handover.

---

## **7. Commercial Terms & Quality Guarantees**

1. **Committed Turnkey Timeline:** Complete delivery of both operational applications within **up to 1 month (3 – 4 weeks)** from kickoff & advance payment.
2. **Validity:** This quotation remains valid for **15 days** from the date of issue.
2. **Intellectual Property:** Upon final milestone settlement, 99 Care receives a perpetual, non-exclusive license to use the developed applications for their internal business operations.
3. **30-Day Technical Warranty:** Includes 30 days of complimentary technical support starting from the live deployment date to resolve any software defects or workflow issues.
4. **Infrastructure Continuity:** Uses your existing Supabase project, requiring no additional server overhead or recurring third-party software licensing fees for base operations.

---

## **Acceptance & Authorization**

To accept this quotation and authorize the commencement of work, please sign and return a copy of this document.

<br>

**Prepared & Submitted By:**  

**Authorized Signature:** ______________________________________  
**Name:** Tanishq Kachiwala  
**Designation:** Lead Developer & Technology Integration Partner  
*(Architect & Developer of 99Care OS & Public Web Platform)*  
**Date:** November 19, 2026  

<br>

**Accepted & Authorized on behalf of 99 Care:**  

**Authorized Signatory:** ______________________________________  
**Name:** Mr. Divyesh Patel  
**Designation:** Director / Owner, 99 Care Home Healthcare & Support Services  
**Date:** ___________________________________________________  
