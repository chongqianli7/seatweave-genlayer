# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }
import json
from genlayer import *

SOURCE = "https://raw.githubusercontent.com/datasets/population/main/data/population.csv"


def census(codes: list, year: int) -> str:
    response = gl.nondet.web.get(SOURCE)
    if response.status != 200:
        raise gl.vm.UserError("SERIES_UNAVAILABLE")
    values = {}
    for line in response.body.decode("utf-8").splitlines()[1:]:
        fields = line.rsplit(",", 3)
        if len(fields) != 4:
            raise gl.vm.UserError("INVALID_ROW")
        _, code, period, value = fields
        if code in codes and period == str(year):
            if code in values or not value.isdigit() or int(value) <= 0:
                raise gl.vm.UserError("INVALID_OBSERVATION")
            values[code] = int(value)
    if len(values) != 2:
        raise gl.vm.UserError("INCOMPLETE_SERIES")
    return json.dumps([values[code] for code in codes])


class Seatweave(gl.Contract):
    count: u256
    plans: TreeMap[u256, str]

    def __init__(self):
        self.count = u256(0)

    @gl.public.write
    def draft(self, left: str, right: str, year: u32, seats: u32, delegate: str):
        owner = str(gl.message.sender_address).lower()
        delegate = str(Address(delegate)).lower()
        if delegate == owner or delegate == "0x" + "0" * 40:
            raise gl.vm.UserError("INDEPENDENT_DELEGATE_REQUIRED")
        allowed = ("KEN", "UGA", "BRA", "IND", "CAN", "JPN", "FRA", "DEU")
        if left == right or left not in allowed or right not in allowed:
            raise gl.vm.UserError("INVALID_REGIONS")
        if not 2000 <= year <= 2022 or not 3 <= seats <= 51:
            raise gl.vm.UserError("INVALID_RULE")
        self.count = u256(self.count + 1)
        self.plans[self.count] = json.dumps({"owner": owner, "delegate": delegate, "codes": [left, right],
            "year": int(year), "seats": int(seats), "status": "DRAFT"})

    @gl.public.write
    def ratify(self, number: u256):
        if number not in self.plans:
            raise gl.vm.UserError("UNKNOWN_PLAN")
        plan = json.loads(self.plans[number])
        if plan["status"] != "DRAFT":
            raise gl.vm.UserError("PLAN_FINAL")
        if plan["delegate"] != str(gl.message.sender_address).lower():
            raise gl.vm.UserError("DELEGATE_REQUIRED")
        def inspect() -> str:
            return census(plan["codes"], plan["year"])
        populations = json.loads(gl.eq_principle.strict_eq(inspect))
        total = sum(populations)
        allocation = [n * plan["seats"] // total for n in populations]
        if sum(allocation) < plan["seats"]:
            index = max(range(2), key=lambda i: (populations[i] * plan["seats"] % total, plan["codes"][i]))
            allocation[index] += 1
        plan.update(populations=populations, allocation=allocation,
                    status="FROZEN" if min(allocation) == 0 else "RATIFIED")
        self.plans[number] = json.dumps(plan)

    @gl.public.view
    def record(self, number: u256) -> str:
        return self.plans.get(number, "")

    @gl.public.view
    def total(self) -> u256:
        return self.count
