import { redirect } from "next/navigation";

/** "Especialidades" passou a se chamar "Temas" (ajustes da homologação): o endereço antigo leva ao novo. */
export default function EspecialidadesAgoraTemas() {
  redirect("/liame/temas");
}
