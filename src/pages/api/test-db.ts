import type { APIRoute } from "astro";
import pool from "../../lib/db";

export const GET: APIRoute = async () => {
  try {
    const result = await pool.query("SELECT 1 AS ok");

    return Response.json({
      connected: true,
      result: result.rows[0],
    });

  } catch (error) {
    console.error("PostgreSQL connection failed:", error);

    return Response.json(
      {
        connected: false,
        message: "Database connection failed",
      },
      { status: 500 }
    );
  }
};