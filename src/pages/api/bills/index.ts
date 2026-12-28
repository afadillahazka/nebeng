import type { APIRoute } from "astro";
import pool from "../../../lib/db";
import { randomInt } from "node:crypto";

const CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function generateBillId(): string {
  return Array.from(
    { length: 8 },
    () => CHARACTERS[randomInt(CHARACTERS.length)]
  ).join("");
}

export const POST: APIRoute = async ({ request }) => {
  try {
    const data = await request.json();

    if (
      !data ||
      typeof data.r !== "string" ||
      !Array.isArray(data.p) ||
      !Number.isFinite(data.gt)
    ) {
      return Response.json(
        { ok: false, error: "Data tagihan tidak valid" },
        { status: 400 }
      );
    }

    // Maksimal 5 percobaan jika ID sudah digunakan
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = generateBillId();

      try {
await pool.query(
  `INSERT INTO public.bills (id, restaurant, bill_data)
   VALUES ($1, $2, $3)`,
  [id, data.r, JSON.stringify(data)]
);

        return Response.json({
          ok: true,
          id
        });

      } catch (error: any) {
        // PostgreSQL unique_violation
        if (error.code === "23505") {
          continue;
        }

        throw error;
      }
    }

    return Response.json(
      { ok: false, error: "Gagal membuat ID unik" },
      { status: 500 }
    );

  } catch (error) {
    console.error("Database error:", error);

    return Response.json(
      { ok: false, error: "Gagal menyimpan tagihan" },
      { status: 500 }
    );
  }
};
