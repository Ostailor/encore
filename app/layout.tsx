import "@fontsource-variable/manrope";
import "@fontsource/anton/latin-400.css";
import "./globals.css";

export const metadata = {
  title: "Encore — Live events & tickets",
  description:
    "Find your next live show. Choose a seat, reserve it, and bring your digital ticket.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
