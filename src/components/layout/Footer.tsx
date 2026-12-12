import { Link } from 'react-router-dom';
import { SERVICE_LOCATIONS, SERVICE_CITY_SUMMARY } from '@/data/locations';

export default function Footer() {
  return (
    <footer className="bg-[#0F172A] dark:bg-slate-950 text-white pt-20 pb-8">
      <div className="container mx-auto px-6 max-w-7xl">
        {/* Top section: 4-column grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12 mb-16">
          
          {/* Col 1: Brand & Social */}
          <div>
            <div className="bg-white/95 p-3 rounded-2xl inline-block mb-6 shadow-sm">
              <img 
                src="/99care-logo.png" 
                alt="99 Care Logo" 
                className="h-12 sm:h-14 w-auto object-contain" 
              />
            </div>
            <p className="text-gray-400 text-sm leading-relaxed mb-4 pr-4">
              Professional home healthcare, delivered with care. Serving families across <span className="text-gray-200 font-medium">{SERVICE_CITY_SUMMARY}</span> with compassion and medical excellence.
            </p>
            <div className="flex flex-wrap gap-1.5 mb-8">
              {SERVICE_LOCATIONS.map((loc) => (
                <Link
                  key={loc.name}
                  to={`/appointment?city=${encodeURIComponent(loc.selectValue)}`}
                  className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-gray-300 hover:bg-brand-blue hover:text-white hover:border-brand-blue transition-colors"
                >
                  {loc.name}
                </Link>
              ))}
            </div>
            <div className="flex gap-4">
              {/* Facebook */}
              <a href="https://www.facebook.com/people/99-Care/61572902891369/" target="_blank" rel="noopener noreferrer" className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:bg-brand-blue hover:text-white hover:border-brand-blue transition-all">
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                </svg>
              </a>
              {/* Instagram */}
              <a href="https://www.instagram.com/99careservy/" target="_blank" rel="noopener noreferrer" className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:bg-brand-blue hover:text-white hover:border-brand-blue transition-all">
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/>
                </svg>
              </a>
              {/* WhatsApp */}
              <a href="https://api.whatsapp.com/send/?phone=919016116564&text&type=phone_number&app_absent=0" target="_blank" rel="noopener noreferrer" className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:bg-brand-green hover:text-white hover:border-brand-green transition-all">
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                </svg>
              </a>
              {/* X / Twitter */}
              <a href="https://x.com/99CARESERVY" target="_blank" rel="noopener noreferrer" className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:bg-brand-blue hover:text-white hover:border-brand-blue transition-all">
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.746l7.73-8.835L1.254 2.25H8.08l4.253 5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                </svg>
              </a>
            </div>
          </div>

          {/* Col 2: Quick Links */}
          <div>
            <h4 className="font-bold text-white mb-6 uppercase tracking-wider text-sm">Quick Links</h4>
            <div className="flex flex-col gap-4 text-sm">
              <Link to="/about" className="text-gray-400 hover:text-white transition-colors w-w-fit">About Us</Link>
              <Link to="/services" className="text-gray-400 hover:text-white transition-colors w-w-fit">Services</Link>
              <Link to="/reviews" className="text-gray-400 hover:text-white transition-colors w-fit">Patient Reviews</Link>
              <Link to="/appointment" className="text-gray-400 hover:text-white transition-colors w-fit">Appointment</Link>
              <Link to="/contact" className="text-gray-400 hover:text-white transition-colors w-w-fit">Contact Us</Link>
            </div>
          </div>

          {/* Col 3: Our Services */}
          <div>
            <h4 className="font-bold text-white mb-6 uppercase tracking-wider text-sm">Our Services</h4>
            <div className="flex flex-col gap-4 text-sm">
              <Link to="/services/nursing-services-on-demand" className="text-gray-400 hover:text-white transition-colors w-fit">Nursing Care</Link>
              <Link to="/services/wound-care" className="text-gray-400 hover:text-white transition-colors w-fit">Wound Care</Link>
              <Link to="/services/injection-at-home" className="text-gray-400 hover:text-white transition-colors w-fit">Injection at Home</Link>
              <Link to="/services/respiratory-care-at-home" className="text-gray-400 hover:text-white transition-colors w-fit">Respiratory Care</Link>
              <Link to="/services/maternity-care" className="text-gray-400 hover:text-white transition-colors w-fit">Maternity Care</Link>
              <Link to="/services/new-born-baby-care" className="text-gray-400 hover:text-white transition-colors w-fit">New Born Baby Care</Link>
              <Link to="/services/baby-care" className="text-gray-400 hover:text-white transition-colors w-fit">Baby Care</Link>
              <Link to="/services/japa-care" className="text-gray-400 hover:text-white transition-colors w-fit">Japa Care (Post-Delivery)</Link>
              <Link to="/services/old-age-person-care" className="text-gray-400 hover:text-white transition-colors w-fit">Old Age Care</Link>
            </div>
          </div>

          {/* Col 4: Contact */}
          <div>
            <h4 className="font-bold text-white mb-6 uppercase tracking-wider text-sm">Contact Us</h4>
            <div className="flex flex-col gap-4 text-sm text-gray-400">
              <p>📞 +91 9016116564</p>
              <p>📧 99careforyou@gmail.com</p>
              <p>📍 104, Fortune Mall, Galaxy Circle, Adajan, Surat – 395009</p>
              <p className="text-xs text-gray-400 leading-relaxed">
                <strong className="text-gray-300 block mb-1">Service Cities:</strong>
                {SERVICE_CITY_SUMMARY}
              </p>
              <Link to="/appointment" className="text-[#1AA6A8] hover:text-white transition-colors font-semibold">Book Appointment →</Link>
            </div>
          </div>

        </div>

        {/* Divider & Bottom bar */}
        <div className="border-t border-gray-800 dark:border-slate-800 pt-8 flex flex-col md:flex-row items-center justify-between gap-6">
          <p className="text-xs text-gray-500 font-medium tracking-wide">
            © 2025 99 CARE — All Rights Reserved | Powered by 99FIX ALL FACILITIES & SERVICES
          </p>
          <div className="flex gap-8 text-[10px] font-bold uppercase tracking-[0.2em] text-gray-500">
            <Link to="/privacy" className="hover:text-white transition-colors">Privacy Policy</Link>
            <Link to="/terms" className="hover:text-white transition-colors">Terms & Conditions</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
