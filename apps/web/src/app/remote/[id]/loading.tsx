export default function RemoteDeviceLoading() {
  return (
    <div className="min-h-dvh bg-[#07070a] text-[#f4f6fa]">
      <header className="border-b border-[#242836] bg-[#0b0c11]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <span className="text-lg font-bold tracking-tight text-[#f4f6fa]">
            AuraCast
          </span>
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        role="status"
        aria-live="polite"
        className="mx-auto max-w-6xl px-4 py-12 sm:px-6"
      >
        <div className="rounded-2xl border border-[#242836] bg-[#111218] p-8">
          <p className="text-sm font-medium text-[#f4f6fa]">
            Memuat ruang kerja perangkat TV...
          </p>
          <p className="mt-1 text-xs text-[#8e97ab]">
            Memverifikasi kepemilikan perangkat dan pengaturan terkini.
          </p>
        </div>
      </main>
    </div>
  );
}
