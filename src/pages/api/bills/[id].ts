import type { APIRoute } from "astro";
import pool from "../../../lib/db";

export const GET: APIRoute = async ({ params }) => {
  try {
    const id = params.id;

    if (!id || !/^[A-Za-z0-9]{8}$/.test(id)) {
  return Response.json(
    { ok: false, error: "ID tidak valid" },
    { status: 400 }
  );
} 
    const result = await pool.query(
  "SELECT bill_data FROM public.bills WHERE id = $1",
  [id]
);

    if (result.rows.length === 0) {
      return Response.json(
        { ok: false, error: "Tagihan tidak ditemukan" },
        { status: 404 }
      );
    }

    return Response.json({
      ok: true,
      data: result.rows[0].bill_data
    });

  } catch (error) {
    console.error("Database error:", error);

    return Response.json(
      { ok: false, error: "Gagal mengambil tagihan" },
      { status: 500 }
    );
  }
};
