import Link from 'next/link';
import { ShieldCheck, ArrowRight, Store, Zap } from 'lucide-react';

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-6 bg-slate-950 text-white relative overflow-hidden">
      {/* Background Decor */}
      <div className="absolute top-0 left-0 w-full h-full overflow-hidden z-0">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-600/10 rounded-full blur-[120px]"></div>
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-cyan-600/10 rounded-full blur-[120px]"></div>
      </div>

      <div className="z-10 max-w-4xl text-center space-y-8 animate-in fade-in slide-in-from-bottom-8 duration-1000">
        <div className="inline-flex items-center space-x-2 bg-blue-500/10 text-blue-400 px-4 py-2 rounded-full border border-blue-500/20 mb-4">
          <Zap size={16} />
          <span className="text-xs font-bold tracking-wide">Plataforma de Notificaciones en tiempo real</span>
        </div>

        <div className="space-y-4">
          <div className="flex justify-center mb-6">
            <div className="p-4 bg-blue-600 rounded-3xl shadow-2xl shadow-blue-600/20">
              <ShieldCheck size={64} className="text-white" />
            </div>
          </div>
          <h1 className="text-6xl md:text-8xl font-black tracking-tighter text-white">
            PayAlert
          </h1>
          <p className="text-xl text-slate-400 max-w-2xl mx-auto font-medium leading-relaxed">
            La solución definitiva para que tus negocios reciban notificaciones de pagos instantáneas de Mercado Pago y Ualá Bis.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-8">
          <Link href="/login" className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white font-black py-5 px-10 rounded-2xl transition-all shadow-xl shadow-blue-600/25 active:scale-95 flex items-center justify-center space-x-3 text-lg">
            <span>Comenzar ahora</span>
            <ArrowRight size={20} />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-16 border-t border-slate-900">
          {[
            { title: 'Gestión Total', desc: 'Panel centralizado para administrar todos tus clientes y negocios.', icon: ShieldCheck },
            { title: 'Multisucursal', desc: 'Permite que tus clientes gestionen todas sus tiendas desde un solo lugar.', icon: Store },
            { title: 'Pagos Seguros', desc: 'Integración certificada con las principales pasarelas de pago.', icon: Zap }
          ].map((feat, i) => (
            <div key={i} className="flex flex-col items-center text-center space-y-3">
              <div className="text-blue-500 bg-blue-500/10 w-10 h-10 rounded-lg flex items-center justify-center">
                <feat.icon size={20} />
              </div>
              <h3 className="font-bold text-slate-200">{feat.title}</h3>
              <p className="text-sm text-slate-400 leading-relaxed max-w-[20rem]">{feat.desc}</p>
            </div>
          ))}
        </div>

        {/* Contact Section */}
        <div className="pt-12 mt-12 pb-20 border-t border-slate-900 w-full max-w-2xl mx-auto flex flex-col items-center">
          <h2 className="text-2xl font-bold text-slate-200 mb-4 text-center">¿Tenés dudas? Contactanos</h2>
          <p className="text-slate-400 text-center mb-6">Estamos para ayudarte a configurar tu negocio.</p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <a
              href="mailto:tecnofusion.it@gmail.com"
              className="w-full sm:w-auto bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold py-3 px-6 rounded-xl transition-all border border-slate-700 flex items-center justify-center space-x-2"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="16" x="2" y="4" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>
              <span>tecnofusion.it@gmail.com</span>
            </a>
          </div>
        </div>
      </div>

      <nav aria-label="Páginas legales" className="z-10 mt-[-3rem] mb-24 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm font-medium">
        <Link href="/privacidad" className="inline-flex min-h-10 items-center text-slate-400 underline decoration-slate-600 underline-offset-4 hover:text-white">Privacidad</Link>
        <Link href="/terminos" className="inline-flex min-h-10 items-center text-slate-400 underline decoration-slate-600 underline-offset-4 hover:text-white">Términos del servicio</Link>
      </nav>

      <div className="absolute bottom-8 text-center">
        <p className="text-slate-400 text-[10px] sm:text-xs font-medium tracking-wide">
          © 2026 PayAlert Systems
        </p>
        <p className="text-slate-400 text-[10px] sm:text-xs mt-1">
          Desarrollado por{' '}
          <a
            href="https://tecnofusion.dev"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center text-blue-400 hover:text-blue-300 transition-colors"
          >
            TecnoFusion IT
          </a>
        </p>
      </div>
    </main>
  );
}
