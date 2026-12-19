import datetime as dt

from app.ids import box_header, expand_blocks, number_in_series, parse_cases, parse_date


def test_case_numbers_from_form_cells():
    assert parse_cases("s67-1234") == ["S67-01234"]
    assert parse_cases("S67-05678, s67-05678") == ["S67-05678"]  # same case twice
    assert parse_cases("S670001234") == ["S67-01234"]
    assert parse_cases("67-05678", default_prefix="S") == ["S67-05678"]
    assert parse_cases("67-05678") == []
    assert parse_cases("s67-1, 67-3", default_prefix="S") == ["S67-00001", "S67-00003"]
    assert parse_cases("CB68-0012 และ M67-00002") == ["CB68-00012", "M67-00002"]
    assert parse_cases("S69-11 A12") == ["S69-00011"]


def test_running_numbers_in_sheets():
    assert number_in_series(4321.0, "S", "65") == "S65-04321"
    assert number_in_series(2525.17857142857, "S", "67") is None  # drag-fill typo, never rounded
    assert number_in_series(0, "S", "66") is None
    assert number_in_series("CB68-0012", "S", "68") == "CB68-00012"


def test_block_lists():
    assert expand_blocks("A1-A4,B1") == ["A1", "A2", "A3", "A4", "B1"]
    assert expand_blocks("1A-5A") == ["1A", "2A", "3A", "4A", "5A"]
    assert expand_blocks("1A-1C") == ["1A", "1B", "1C"]
    assert expand_blocks("C2-C2") == ["C2"]
    assert expand_blocks("1A-3E") is None  # cannot be read without guessing
    assert expand_blocks("A1-B3") is None
    assert expand_blocks("") is None


def test_dates():
    # typed '9/5/2567' (9 May), Excel stored 5 Sept 2567: swap back
    assert parse_date(dt.datetime(2567, 9, 5))[0] == "2024-05-09"
    # typed '1/12/68' (1 Dec 2568), Excel stored 12 Jan 1968
    assert parse_date(dt.datetime(1968, 1, 12))[0] == "2025-12-01"
    assert parse_date(dt.datetime(2025, 8, 15)) == ("2025-08-15", None)  # normal year: trusted
    assert parse_date("17/3/2568")[0] == "2025-03-17"
    assert parse_date("อาจารย์ปิติเบิก 19/1/2569")[0] == "2026-01-19"
    assert parse_date("17/112/2567")[0] is None  # typo stays unread
    assert parse_date("31/6/65")[0] is None  # June has 30 days


def test_box_headers():
    assert box_header("167 14/06/67") == (167, "2024-06-14", None)
    assert box_header("18/11/65      165")[:2] == (165, "2022-11-18")
    assert box_header(12.0) == (12, None, None)
    assert box_header("1, 5, 7, 8")[0] is None
